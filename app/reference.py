"""Read only local public exam resources in a networkless renderer subprocess."""
import base64
from io import BytesIO
import json
from pathlib import Path
import math
import resource
import sys

BANK=Path('/bank')


def source(rel):
    path=(BANK/rel).resolve(strict=True)
    if not path.is_relative_to(BANK) or path.relative_to(BANK).parts[0] not in {'resources','pages','data','reprints'}:
        raise ValueError('Bad public source')
    return path


def picture(image):
    image.thumbnail((1500,1860))
    with BytesIO() as stream:
        image.convert('RGB').save(stream,'JPEG',quality=85)
        return {'type':'image','source':{'type':'base64','media_type':'image/jpeg','data':base64.b64encode(stream.getvalue()).decode('ascii')}}


def text(s):
    return {'type':'text','text':s}


def render(doc,kind,ident,force_pdf=False):
    from PIL import Image,ImageDraw
    import pypdfium2 as pdfium
    qs=[q for q in doc['questions'] if kind=='paper' or q['id']==ident]
    if kind=='question' and len(qs)!=1:raise ValueError('Invalid question')
    package={'subject':doc['subject'],'title':doc['title'],'kind':kind,'questions':[]}
    blocks=[];refs=set()
    def name(key,caption):
        refs.add(key);blocks.append(text(key+' '+caption))
    def attach_pdf(rel,key,caption):
        if not rel:return
        with pdfium.PdfDocument(source(rel)) as pdf:
            count=len(pdf)
            if not count:raise ValueError('empty PDF')
            per=1 if count<=9 else 2 if count<=20 else 4
            cols=1 if per==1 else 2
            width,height={1:(1400,1840),2:(990,1400),4:(920,1160)}[per]
            for start in range(0,count,per):
                end=min(start+per,count)
                name(f'{key}{start+1}',f'{caption} 第{start+1}至{end}页，共{count}页，按从左到右、从上到下排列')
                sheet=Image.new('RGB',(width*cols,height*math.ceil((end-start)/cols)),'white')
                for i in range(start,end):
                    page=pdf[i]
                    try:
                        w,h=page.get_size()
                        if not all(math.isfinite(x) and x>0 for x in [w,h]):raise ValueError('invalid page')
                        bitmap=page.render(scale=min(width/w,height/h,3.0),fill_color=(255,255,255,255))
                        try:
                            with bitmap.to_pil() as img:sheet.paste(img,((i-start)%cols*width,(i-start)//cols*height))
                        finally:bitmap.close()
                    finally:page.close()
                blocks.append(picture(sheet));sheet.close()
    def attach_clips(items,tag,caption):
        if not items:return
        name(tag,caption)
        # Pack small fragments vertically without reordering them.
        canvas=None;offset=0
        for rel,rect in items:
            with Image.open(source(rel)) as raw:
                if raw.width*raw.height>32_000_000:raise ValueError('image too large')
                if rect:
                    x,y,r,b=rect
                    if not (0<=x<r<=1 and 0<=y<b<=1):raise ValueError('bad clip')
                    img=raw.crop((int(x*raw.width),int(y*raw.height),math.ceil(r*raw.width),math.ceil(b*raw.height)))
                else:img=raw.copy()
            img.thumbnail((1280,1690))
            if canvas is not None and offset+img.height>1750:
                blocks.append(picture(canvas.crop((0,0,canvas.width,offset))));canvas.close();canvas=None;offset=0
            if canvas is None:canvas=Image.new('RGB',(1280,1760),'white')
            canvas.paste(img,(0,offset));offset+=img.height+6;img.close()
        if canvas is not None:blocks.append(picture(canvas.crop((0,0,canvas.width,offset))));canvas.close()
    need_doc=force_pdf or not qs or any(not q['solution'] and not q['answerImages'] for q in qs)
    if kind=='paper' and doc['answer'] and any(q['answerImages'] or q['review'] for q in qs):need_doc=True
    if doc['document']:
        package['answerDocument']=doc['document'];refs.add('W')
    if kind=='paper' and doc['original'] and doc['original']!=doc['answer']:
        attach_pdf(doc['original'],'P','原卷题面，不是答案')
    if need_doc and doc['answer']:
        attach_pdf(doc['answer'],'A','题库答案或含答案的原卷，需辨明答案所在位置')
    for ix,q in enumerate(qs,1):
        row={k:q[k] for k in ('label','type','text','parts','review')}
        if kind=='question' or not doc['original']:row['context']=q['context']
        if q['solution']:
            ref=f'T{ix}';refs.add(ref);row['solutionRef']=ref;row['solution']=q['solution']
        if kind=='question' or not doc['original']:
            attach_clips(q['questionImages'],f'Q{ix}',f"第{q['label']}题题面，不是答案")
            if kind=='question' and not q['questionImages'] and doc['original'] and (not q['text'] or q['review'] or doc['subject']=='math') and (doc['original']!=doc['answer'] or not need_doc):
                attach_pdf(doc['original'],'P','原卷题面')
        if q['answerImages'] and (kind=='question' or not (doc['answer'] and need_doc)):
            attach_clips(q['answerImages'],f'I{ix}',f"第{q['label']}题标准答案图")
        package['questions'].append(row)
    blocks.insert(0,text(json.dumps(package,ensure_ascii=False,separators=(',',':'))))
    if not any(ref[0] in 'ATIW' for ref in refs):raise ValueError('No answer evidence')
    return {'blocks':blocks,'refs':sorted(refs)}


if __name__=='__main__':
    resource.setrlimit(resource.RLIMIT_AS,(355*1024**2,)*2)
    resource.setrlimit(resource.RLIMIT_CPU,(24,25))
    resource.setrlimit(resource.RLIMIT_CORE,(0,0))
    json.dump(render(**json.load(sys.stdin)),sys.stdout,ensure_ascii=False,separators=(',',':'))

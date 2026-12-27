"""Render every PDF page to JPEG in a bounded process with no network/filesystem secrets."""
from importlib.util import find_spec
from io import BytesIO
import math
import os
from pathlib import Path
import resource
import signal
import struct
import subprocess
import sys
import tempfile

INPUT_MAX = 15 * 1024**2
OUTPUT_MAX = 24 * 1024**2
PAGE_MAX = 5 * 1024**2
PIXELS_MAX = 8_000_000
DPI = 180
TIMEOUT = 70
MAGIC = b'PSJPEG\x01'


class RenderError(Exception):
    pass


class RenderBudget(RenderError):
    pass


def decode_pages(stream):
    if stream.read(len(MAGIC)) != MAGIC:
        raise RenderError('invalid renderer stream')
    result=[]
    total=len(MAGIC)
    while True:
        field=stream.read(4)
        if len(field)!=4:
            raise RenderError('missing final renderer frame')
        size,=struct.unpack('>I',field)
        total+=4+size
        if total>OUTPUT_MAX or size>PAGE_MAX:
            raise RenderBudget('converted JPEG budget exceeded')
        if not size:
            if not result or stream.read(1):
                raise RenderError('invalid renderer completion')
            return result
        frame=stream.read(size)
        if len(frame)!=size or not frame.startswith(b'\xff\xd8') or not frame.endswith(b'\xff\xd9'):
            raise RenderError('invalid JPEG frame')
        result.append(frame)


def renderer_available():
    return Path('/usr/bin/bwrap').is_file() and find_spec('pypdfium2') is not None


def render_pdf(blob):
    if not blob.startswith(b'%PDF-') or len(blob)>INPUT_MAX:
        raise RenderError('invalid or oversized PDF')
    venv=Path(sys.prefix).resolve()
    if venv==Path(sys.base_prefix).resolve() or not (venv/'bin/python').is_file():
        raise RenderError('isolated Python environment required')
    sandbox=Path('/usr/bin/bwrap')
    if not sandbox.is_file():
        raise RenderError('PDF sandbox unavailable')
    cmd=[str(sandbox),'--unshare-all','--new-session','--die-with-parent','--clearenv',
         '--ro-bind','/usr','/usr','--symlink','usr/lib','/lib','--symlink','usr/lib64','/lib64',
         '--ro-bind-try','/etc/fonts','/etc/fonts','--dev','/dev','--tmpfs','/tmp',
         '--ro-bind',str(venv),'/venv','--ro-bind',str(Path(__file__).resolve()),'/renderer.py',
         '--chdir','/tmp','--setenv','HOME','/tmp','--setenv','LC_ALL','C.UTF-8',
         '/venv/bin/python','-I','-B','/renderer.py','--worker']
    # Anonymous file lets the kernel enforce RLIMIT_FSIZE even if the child misbehaves.
    with tempfile.TemporaryFile(mode='w+b') as output:
        try:
            run=subprocess.run(cmd,input=blob,stdout=output,stderr=subprocess.DEVNULL,
                               check=False,timeout=TIMEOUT,cwd='/')
        except subprocess.TimeoutExpired as exc:
            raise RenderBudget('conversion timed out') from exc
        if run.returncode in {3,-signal.SIGXFSZ,-signal.SIGXCPU}:
            raise RenderBudget('conversion exceeded resource limits')
        if run.returncode:
            raise RenderError('PDF could not be rendered')
        output.seek(0)
        return decode_pages(output)


def worker():
    resource.setrlimit(resource.RLIMIT_AS,(320*1024**2,)*2)
    resource.setrlimit(resource.RLIMIT_CPU,(20,21))
    resource.setrlimit(resource.RLIMIT_FSIZE,(OUTPUT_MAX,)*2)
    resource.setrlimit(resource.RLIMIT_CORE,(0,0))
    try:
        import pypdfium2 as pdfium
        blob=sys.stdin.buffer.read(INPUT_MAX+1)
        if len(blob)>INPUT_MAX or not blob.startswith(b'%PDF-'):
            raise RenderError('invalid input PDF')
        out=sys.stdout.buffer
        out.write(MAGIC)
        total=len(MAGIC)
        with pdfium.PdfDocument(blob) as doc:
            if not len(doc):
                raise RenderError('empty PDF')
            for i in range(len(doc)):
                page=doc[i]
                try:
                    width,height=page.get_size()
                    scale=DPI/72
                    if not all(math.isfinite(x) and 0<x<=5000 for x in (width,height)) or math.ceil(width*scale)*math.ceil(height*scale)>PIXELS_MAX:
                        raise RenderBudget('PDF page pixel limit exceeded')
                    bitmap=page.render(scale=scale,fill_color=(255,255,255,255),draw_annots=True)
                    try:
                        with bitmap.to_pil() as image, BytesIO() as jpeg:
                            if image.mode=='RGB':
                                image.save(jpeg,'JPEG',quality=90,subsampling=0)
                            else:
                                with image.convert('RGB') as rgb:
                                    rgb.save(jpeg,'JPEG',quality=90,subsampling=0)
                            data=jpeg.getvalue()
                            total+=4+len(data)
                            if len(data)>PAGE_MAX or total+4>OUTPUT_MAX:
                                raise RenderBudget('converted JPEG budget exceeded')
                            out.write(struct.pack('>I',len(data))); out.write(data)
                    finally:
                        bitmap.close()
                finally:
                    page.close()
        out.write(b'\x00'*4)
        out.flush()
    except (RenderBudget, MemoryError):
        return 3
    except Exception:
        return 2
    return 0


if __name__=='__main__':
    if sys.argv[1:]!=['--worker']:
        sys.exit(2)
    sys.exit(worker())

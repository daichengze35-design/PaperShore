"""Read-only index of the existing site, with a separate, explicit grading rubric."""
import hashlib
import json
import os
from pathlib import Path
import re

SITE = Path(os.environ.get('PAPERSHORE_MEDIA', Path(__file__).resolve().parents[1] / '.media')).resolve()
SCORING = SITE / 'scoring'
SUBJECTS = frozenset(('math','geography','physics','politics','chemistry','history','biology'))
ACCOUNT_SUBJECTS = SUBJECTS


def encode(value):
    return json.dumps(value, ensure_ascii=False, separators=(',', ':'))


def target_id(subject, paper, question=None, part=None):
    if question is None:
        return paper
    return 'q-' + hashlib.sha256(encode([subject, paper, question, part]).encode()).hexdigest()[:32]


def tags(entry):
    values = [entry.get('topic'), *(entry.get('extra') or ()), *(entry.get('topics') or ())]
    output = []
    for value in values:
        if not isinstance(value, str):
            continue
        for label in re.split(r'[；;|]', value):
            parts = tuple(x.strip() for x in label.split('/')[:3] if x.strip())
            if parts and parts not in output:
                output.append(parts)
    return output


def load(path, max_size):
    if path.stat().st_size > max_size:
        raise ValueError(f'Catalog resource too large: {path.name}')
    with path.open(encoding='utf-8') as stream:
        return json.load(stream)


INSERT = '''INSERT INTO targets(kind,id,subject,title,locator,tags,rubric) VALUES(?,?,?,?,?,?,NULL)
ON CONFLICT(kind,id) DO UPDATE SET subject=excluded.subject,title=excluded.title,locator=excluded.locator,tags=excluded.tags'''


def bank_dir(subject, site=SITE):
    folder = 'physics-motion' if subject == 'physics' else subject
    return (Path(site) / 'data/lazy' / folder).resolve()


def index(store, site=SITE):
    totals = {}
    for subject in sorted(SUBJECTS):
        directory = bank_dir(subject, site)
        groups = load(directory / 'catalog.json', 12_000_000)['groups']
        count = [0, 0, 0]
        with store.tx() as db:
            for group in groups:
                for paper in group['papers']:
                    paper_id = str(paper['id'])
                    title = str(paper['title'])
                    track = group.get('track')
                    locator = {'paper': f'{track}:{paper_id}' if subject == 'politics' and track in {'exam', 'mock'} else paper_id}
                    db.execute(INSERT, ('paper',paper_id,subject,title,encode(locator),'[]'))
                    count[0] += 1
                    questions = paper.get('questions') or []
                    ids = [str(q.get('n', '')) for q in questions]
                    if len(ids) != len(set(ids)) or (ids and '' in ids):
                        raise ValueError(f'Ambiguous question labels: {paper_id}')
                    details = {}
                    if paper.get('__detail'):
                        path = (directory / paper['__detail']).resolve()
                        if not path.is_relative_to(directory):
                            raise ValueError('Unsafe detail path')
                        items = load(path, 4_000_000)
                        if isinstance(items, list):
                            listed = [str(q.get('n', '')) for q in items]
                            if len(listed) == len(set(listed)):
                                details = dict(zip(listed, items))
                    for q, label in zip(questions, ids):
                        detailed = details.get(label, {})
                        children = detailed.get('subparts') or detailed.get('parts') or q.get('parts') or []
                        children = [p for p in children if isinstance(p, dict)]
                        paths = list(dict.fromkeys(tags(q) + tags(detailed) + [x for child in children for x in tags(child)]))
                        q_loc = {**locator, 'question': label}
                        db.execute(INSERT, ('question',target_id(subject,paper_id,label),subject,f'{title} · 第 {label} 题',encode(q_loc),encode(paths or [('待核',)])))
                        count[1] += 1
                        part_labels = [str(p.get('n') or p.get('number') or '').strip() for p in children]
                        for part, part_n in zip(children, part_labels):
                            if not part_n or part_labels.count(part_n) > 1:
                                continue
                            loc = {**q_loc, 'part': part_n}
                            db.execute(INSERT, ('question',target_id(subject,paper_id,label,part_n),subject,f'{title} · 第 {label} 题（{part_n}）',encode(loc),encode(tags(part) or paths or [('待核',)])))
                            count[2] += 1
        totals[subject] = count
    return totals

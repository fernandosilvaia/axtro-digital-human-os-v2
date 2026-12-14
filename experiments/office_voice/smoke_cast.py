"""Check only local, individually approved, synthetic characters."""
from pathlib import Path
import asyncio
import json
import hashlib
from presenter import Presenter
from voice import Voice, STYLES
from mary import MARY
import os


async def verify():
    base=Path(os.environ['KOKORO_DIR']).parent
    config=json.loads((base/os.environ.get('OFFICE_CAST_CONFIG','office.json')).read_text())
    voice=Voice(base/'kokoro')
    try:
        for role in STYLES:
            target=MARY if role=='mary' else config['OFFICE_'+role.removeprefix('office_').upper()+'_ID']
            path=base/'approved'/(target+'.jpg')
            assert hashlib.sha256(path.read_bytes()).hexdigest()==path.with_suffix('.sha256').read_text().split()[1]
            p=Presenter(path)
            try:
                pcm=voice.render("Olá, tudo bem? Vamos conversar?",role)
                plan=await p.plan(pcm)
                frame=await p.frame(plan,6)
                assert frame.width==960 and frame.height==540 and bytes(frame.data)!=bytes(p.idle.data)
                print('verified',role,len(pcm)//48,'ms',flush=True)
            finally:
                p.close()
    finally:
        voice.close()


if __name__=='__main__':
    asyncio.run(verify())

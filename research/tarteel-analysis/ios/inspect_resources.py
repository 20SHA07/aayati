exec((__import__('pathlib').Path(__file__).parent/'inspect_ipa.py').read_text().split('print(json.dumps')[0])
import sqlite3
schemas={}
for name in ['quran-data.sqlite','search-data.sqlite','reciter-audio-timing.sqlite']:
    data=z.read(app+name); out=raw/name;out.write_bytes(data)
    try:
        con=sqlite3.connect(out.as_uri()+'?mode=ro',uri=True)
        rows=con.execute("select type,name,sql from sqlite_master where type in ('table','index') order by type,name").fetchall()
        tables=[]
        for typ,n,sql in rows:
            item={'type':typ,'name':n,'sql':sql}
            if typ=='table':item['rows']=con.execute('select count(*) from "'+n.replace('"','""')+'"').fetchone()[0]
            tables.append(item)
        schemas[name]=tables;con.close()
    except Exception as e:schemas[name]={'error':str(e),'header':data[:16].hex()}
(root/'sqlite-schemas.json').write_text(json.dumps(schemas,indent=2),encoding='utf8')
j=z.read(app+'main.jsbundle');(raw/'main.jsbundle').write_bytes(j)
# Hermes compact string table: fixed header through stringKindCount (version 96 observed).
header=struct.unpack_from('<QII20s17I',j)
version=struct.unpack_from('<I',j,8)[0]
counts=struct.unpack_from('<17I',j,32)
# Decode table using the standard Hermes bytecode header field order; validate every range.
fields=['fileLength','globalCodeIndex','functionCount','stringKindCount','identifierCount','stringCount','overflowStringCount','stringStorageSize','bigIntCount','bigIntStorageSize','regExpCount','regExpStorageSize','arrayBufferSize','objKeyBufferSize','objValueBufferSize','segmentID','cjsModuleCount']
meta=dict(zip(fields,counts));meta.update(magic=j[:8].hex(),version=version)
# The full 128-byte header is followed by compact 16-byte function headers.
strings_out=[]
table=128+meta['functionCount']*16+meta['stringKindCount']*4+meta['identifierCount']*4
overflow=table+meta['stringCount']*4
storage=overflow+meta['overflowStringCount']*8
for i in range(meta['stringCount']):
    v=struct.unpack_from('<I',j,table+i*4)[0]
    utf16=v&1;offset=(v>>1)&0x7fffff;length=v>>24
    if length==255:offset,length=struct.unpack_from('<II',j,overflow+offset*8)
    start=storage+offset;end=start+length*(2 if utf16 else 1)
    if end>len(j):continue
    try:s=j[start:end].decode('utf-16le' if utf16 else 'utf8')
    except Exception:continue
    strings_out.append((i,start,s))
meta.update(table_offset=table,storage_offset=storage,decoded_strings=len(strings_out))
hosts=sorted(set(m.group(1).lower() for _,_,s in strings_out for m in re.finditer(r'(?:https?|wss?)://(?:[^/@\s]+@)?([a-zA-Z0-9.-]+)',s) if '.' in m.group(1)))
categories={k:[] for k in ['recogni','speech','transcri','memor','review','mistake','goal','streak','sqlite','websocket','audio','session','offline','spot','sync','storage','tajweed','recitation','sentry','amplitude','mixpanel']}
for index,off,s in strings_out:
    for k in categories:
        if k in s.lower() and len(s)<300 and not re.search(r'(?i)(https?://|api.?key|token|secret|password)',s):categories[k].append({'index':index,'offset':off,'text':s})
res={'scope':'Supplemental static Hermes string table; declaration/candidate evidence only, no control-flow analysis','header':meta,'hosts':hosts,'matches':categories}
(root/'hermes-string-evidence.json').write_text(json.dumps(res,indent=2,ensure_ascii=False),encoding='utf8')
focused=[]
for index,off,s in strings_out:
    if len(s)<5000 and re.search(r'(?i)(CREATE TABLE|voice-v2|FSRS|Srs(Mistake|Retention|Interval)|recognitionModel|onPartialTranscript|receivedTranscript|expectedTranscript|new STT server|tarteel-data|session.*sqlite|sessions.*db|mmkv|watermelon)',s) and not re.search(r'(?i)(api.?key|token|secret|password)',s):
        if re.search(r'https?://',s):continue
        focused.append({'index':index,'offset':off,'text':s})
(root/'focused-resource-evidence.json').write_text(json.dumps(focused,indent=2,ensure_ascii=False),encoding='utf8')
print(json.dumps({'header':meta,'focused':focused},indent=2,ensure_ascii=True))

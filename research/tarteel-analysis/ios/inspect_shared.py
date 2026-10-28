import pathlib,zipfile,re,json,hashlib,plistlib
p=pathlib.Path(__file__).parent;z=zipfile.ZipFile('C:/Users/shaha/Downloads/Tarteel-IPAOMTK.COM.ipa')
name='Payload/Tarteel.app/Frameworks/shared.framework/shared';b=z.read(name)
terms=['recogni','transcri','mistake','session','fsrs','audio','voice','memor','goal','review','sync','sqlite','kotlin']
matches={k:[] for k in terms}
for m in re.finditer(rb'[\x20-\x7e]{5,}',b):
    s=m.group().decode();
    if len(s)>250 or re.search(r'(?i)(https?://|api.?key|token|secret|password)',s):continue
    for k in terms:
        if k in s.lower() and len(matches[k])<80:matches[k].append({'offset':m.start(),'text':s})
privacy={}
for n in z.namelist():
    if n.endswith('.xcprivacy'):
        try:privacy[n]=plistlib.loads(z.read(n))
        except Exception:pass
(p/'shared-framework-strings.json').write_text(json.dumps({'path':name,'size':len(b),'sha256':hashlib.sha256(b).hexdigest(),'matches':matches},indent=2),encoding='utf8')
(p/'privacy-manifests.json').write_text(json.dumps(privacy,indent=2,default=str),encoding='utf8')
print(json.dumps({'shared_size':len(b),'selected':{k:v[:8] for k,v in matches.items()},'privacy_manifests':len(privacy)},indent=2))

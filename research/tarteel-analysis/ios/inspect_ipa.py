import zipfile, plistlib, json, hashlib, pathlib, re, struct
root = pathlib.Path(__file__).parent
src = pathlib.Path('C:/Users/shaha/Downloads/Tarteel-IPAOMTK.COM.ipa')
raw = root / 'raw'; raw.mkdir(exist_ok=True)
z = zipfile.ZipFile(src)
inventory = [{'path':i.filename,'size':i.file_size,'compressed_size':i.compress_size} for i in z.infolist()]
(root/'archive-inventory.json').write_text(json.dumps(inventory,indent=2),encoding='utf8')
plists={}
for i in z.infolist():
    if i.filename.endswith('.plist'):
        try:
            p = plistlib.loads(z.read(i))
            # only selected metadata: exclude key-bearing service configuration values
            if i.filename.endswith('/Info.plist'):
                allowed=['CFBundleIdentifier','CFBundleName','CFBundleDisplayName','CFBundleVersion','CFBundleShortVersionString','CFBundleExecutable','MinimumOSVersion','DTPlatformName','DTPlatformVersion','DTSDKName','DTXcode','UIDeviceFamily','UIRequiredDeviceCapabilities','LSApplicationQueriesSchemes','NSAppTransportSecurity','CFBundleURLTypes','NSMicrophoneUsageDescription','NSSpeechRecognitionUsageDescription','NSCameraUsageDescription','NSPhotoLibraryUsageDescription','UIBackgroundModes']
                plists[i.filename]={k:p[k] for k in allowed if k in p}
        except Exception: pass
(root/'plist-metadata.json').write_text(json.dumps(plists,indent=2,default=str),encoding='utf8')
main = next(n for n in plists if n.count('/')==2)
app = main[:-len('Info.plist')]
exe = app+plists[main]['CFBundleExecutable']
b = z.read(exe); (raw/'Tarteel-executable').write_bytes(b)
strings = [(m.start(),m.group().decode('ascii')) for m in re.finditer(rb'[\x20-\x7e]{5,}',b)]
# Retain only hostnames, never full URLs or credential-bearing strings.
hosts = sorted(set(m.group(1).lower() for _,s in strings for m in re.finditer(r'https?://([a-zA-Z0-9.-]+)',s)))
keywords = ['recogni','speech','transcri','memor','review','mistake','goal','streak','quran','realm','sqlite','coredata','amplitude','firebase','revenuecat','sentry','tensorflow','onnx','whisper','model','websocket','audio','tarteel','correct','session','subscription','graphql']
matches={k:[] for k in keywords}
for off,s in strings:
    for k in keywords:
        if k in s.lower() and len(s)<300 and not re.search(r'(?i)(https?://|api.?key|token|secret|password)',s):
            matches[k].append({'offset':off,'text':s})
for k in matches: matches[k]=matches[k][:200]
(root/'binary-string-evidence.json').write_text(json.dumps({'scope':'Main executable ASCII strings only; matches are declarations, not execution evidence','hosts':hosts,'matches':matches},indent=2),encoding='utf8')
# Mach-O thin headers and load commands, no execution or native disassembly.
mach={'path':exe,'sha256':hashlib.sha256(b).hexdigest(),'magic':b[:4].hex(),'size':len(b),'load_commands':[]}
if b[:4] == bytes.fromhex('cffaedfe'):
    h=struct.unpack_from('<8I',b); mach.update(cputype=h[1],cpusubtype=h[2],filetype=h[3],ncmds=h[4],flags=h[6]); at=32
    for _ in range(h[4]):
        cmd,size=struct.unpack_from('<II',b,at); entry={'cmd':hex(cmd),'offset':at,'size':size}
        if cmd in [0xc,0x18,0x1f,0x80000018,0x8000001f]:
            o=struct.unpack_from('<I',b,at+8)[0]; entry['library']=b[at+o:at+size].split(b'\0')[0].decode(errors='replace')
        if cmd==0x2c: entry.update(zip(['cryptoff','cryptsize','cryptid'],struct.unpack_from('<III',b,at+8)))
        if cmd==0x1d: entry.update(zip(['dataoff','datasize'],struct.unpack_from('<II',b,at+8)))
        mach['load_commands'].append(entry);at+=size
(root/'macho-metadata.json').write_text(json.dumps(mach,indent=2),encoding='utf8')
print(json.dumps({'entries':len(inventory),'main':plists[main],'executable':exe,'binary_bytes':len(b),'frameworks':sorted(n for n in plists if '/Frameworks/' in n),'candidate_resources':[i for i in inventory if re.search(r'(?i)(model|\.onnx$|\.tflite$|\.mlmodel|\.sqlite|\.db$|main\.jsbundle|hermes|ipaomtk|substrate|frida|tweak|dylib$)',i['path'])],'hosts':hosts,'macho':mach},indent=2))

"""Test-only Caddy log privacy with temporary loopback TLS, no host changes."""
import hashlib, http.client, http.server, json, os, pathlib, secrets, socket, ssl
import subprocess, sys, tempfile, threading, time
if len(sys.argv) != 3 or sys.platform != 'linux':
    raise SystemExit('LAB_ARGS_INVALID')
binary = pathlib.Path(sys.argv[1]).resolve(strict=True)
template = pathlib.Path(sys.argv[2]).resolve(strict=True)
assert hashlib.sha256(binary.read_bytes()).hexdigest() == 'a563843e11cbce39c557bd429ebb787d56f49d51d9bbb3292cd9b36b37a60cdf'
host = 'synthetic.example.test'
marker = 'fixture-' + secrets.token_hex(20)
received = []
class Handler(http.server.BaseHTTPRequestHandler):
    def log_message(self, *args): pass
    def do_GET(self):
        received.append((self.path, self.headers.get('Authorization'), self.headers.get('Cookie')))
        self.send_response(303)
        self.send_header('Location', '/auth/oidc/complete')
        self.end_headers()
    def do_POST(self):
        data = self.rfile.read(int(self.headers['Content-Length']))
        received.append((self.path, data.decode()))
        self.send_response(303)
        self.send_header('Location', '/auth/oidc/complete')
        self.end_headers()
def port():
    with socket.socket() as s:
        s.bind(('127.0.0.1',0))
        return s.getsockname()[1]
class Connection(http.client.HTTPSConnection):
    def connect(self):
        self.sock = self._context.wrap_socket(socket.create_connection(('127.0.0.1',self.port),timeout=3),server_hostname=host)
with tempfile.TemporaryDirectory(prefix='jomla-oidc-caddy-') as temp:
    d=pathlib.Path(temp)
    subprocess.run(['openssl','req','-x509','-newkey','rsa:2048','-nodes','-keyout',str(d/'key.pem'),'-out',str(d/'cert.pem'),'-days','1','-subj','/CN='+host,'-addext','subjectAltName=DNS:'+host],check=True,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    upstream=http.server.HTTPServer(('127.0.0.1',0),Handler)
    worker=threading.Thread(target=upstream.serve_forever,daemon=True)
    worker.start()
    proxy=port()
    config=template.read_text()
    for old,new in [('admin 127.0.0.1:2019','admin off'),('https://pilot.example.invalid','https://'+host+':'+str(proxy)),('bind 10.77.0.1','bind 127.0.0.1'),('10.77.0.2/32 10.77.0.3/32','127.0.0.1/32'),('/etc/jomla-pilot-tls/fullchain.pem',str(d/'cert.pem')),('/etc/jomla-pilot-tls/privkey.pem',str(d/'key.pem')),('127.0.0.1:5000','127.0.0.1:'+str(upstream.server_port)),('/srv/jomla-pilot/releases/REPLACE_WITH_REVIEWED_RELEASE_ID/frontend/build',str(d))]:
        assert old in config
        config=config.replace(old,new)
    (d/'Caddyfile').write_text(config)
    env={**os.environ,'HOME':temp,'XDG_CONFIG_HOME':temp,'XDG_DATA_HOME':temp}
    subprocess.run([str(binary),'validate','--config',str(d/'Caddyfile'),'--adapter','caddyfile'],env=env,check=True,capture_output=True)
    print('PASS template validates',flush=True)
    ctx=ssl.create_default_context(cafile=str(d/'cert.pem'))
    with (d/'runtime.log').open('wb') as log:
        process=subprocess.Popen([str(binary),'run','--config',str(d/'Caddyfile'),'--adapter','caddyfile'],env=env,stdout=log,stderr=log)
        def req(method,path,body=None):
            conn=Connection(host,proxy,context=ctx,timeout=3)
            try:
                conn.request(method,path,body=body,headers={'Host':host+':'+str(proxy),'Authorization':'Bearer '+marker,'Cookie':'fixture='+marker,'Referer':'https://example.test/?secret='+marker,'Content-Type':'application/x-www-form-urlencoded'})
                response=conn.getresponse()
                response.read()
                return response.status
            finally:conn.close()
        try:
            for _ in range(50):
                try:
                    with socket.create_connection(('127.0.0.1',proxy),timeout=0.2):break
                except OSError:
                    if process.poll() is not None:raise RuntimeError('PROXY_START_FAILED')
                    time.sleep(.1)
            else:raise RuntimeError('PROXY_NOT_READY')
            path='/api/auth/oidc/microsoft/callback?code='+marker+'&state='+marker
            assert req('GET',path)==303
            assert received[-1]==(path,'Bearer '+marker,'fixture='+marker)
            print('PASS Microsoft query and credentials reach upstream unchanged',flush=True)
            form='code='+marker+'&state='+marker
            assert req('POST','/api/auth/oidc/apple/callback',form)==303
            assert received[-1]==('/api/auth/oidc/apple/callback',form)
            print('PASS Apple form reaches upstream unchanged',flush=True)
            upstream.shutdown();upstream.server_close();worker.join(timeout=3)
            for p in [path,'/API/AUTH/OIDC/MICROSOFT/CALLBACK?unknown='+marker,'/api/auth/oidc/microsoft/callback?code=%'+marker]:
                assert req('GET',p)==502
            print('PASS upstream outage gives 502 including case and malformed query variants',flush=True)
        finally:
            process.terminate()
            process.wait(timeout=10)
            upstream.server_close()
    raw=(d/'runtime.log').read_text()
    assert marker not in raw,'SENSITIVE_MARKER_IN_RUNTIME_LOG'
    logs=[json.loads(line) for line in raw.splitlines() if line.startswith('{')]
    errors=[x for x in logs if x.get('status')==502 and x.get('logger','').startswith('http.log.error')]
    assert len(errors)>=3,'EXPECTED_ERROR_LOGS_MISSING'
    assert all('request' not in e and 'resp_headers' not in e for e in errors)
    assert not any(x.get('logger','').startswith('http.log.access') for x in logs)
    print('PASS real proxy error events retained without synthetic credentials; access logging remains disabled',flush=True)
print('PASS temporary fixture cleanup',flush=True)

import http.server, os
os.chdir('/workspace/vistoly-landing/out')
class H(http.server.SimpleHTTPRequestHandler):
    def do_GET(self):
        p=self.path.split('?')[0].split('#')[0]
        if p!='/' and not os.path.splitext(p)[1] and os.path.exists('.'+p+'.html'):
            self.path=p+'.html'
        return super().do_GET()
    def log_message(self,*a): pass
http.server.ThreadingHTTPServer(('127.0.0.1',3101),H).serve_forever()

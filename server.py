#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Visuales Web App - Modo local
=============================

Sirve la aplicacion web y hace de proxy hacia visuales.uclv.cu en el
mismo origen (/vx/...), evitando por completo los problemas de CORS y
el geo-bloqueo para quien este dentro de Cuba.

Uso:
    python server.py            # puerto 8080
    python server.py 9090       # puerto personalizado

Luego abre http://localhost:8080 en tu navegador.
Sin dependencias externas: solo la libreria estandar de Python 3.
"""

import os
import sys
import threading
import time
import urllib.error
import urllib.request
import webbrowser
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler

SITE = "https://visuales.uclv.cu/"
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8080
APP_DIR = os.path.dirname(os.path.abspath(__file__))
UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36")


class AppHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=APP_DIR, **kwargs)

    # ---------- proxy /vx/ hacia el sitio ----------
    def _is_proxy(self):
        return self.path.startswith("/vx/")

    def _do_proxy(self, send_body=True):
        target = SITE + self.path[len("/vx/"):]
        req = urllib.request.Request(
            target,
            headers={
                "User-Agent": UA,
                "Accept": "text/html,*/*",
                "Accept-Encoding": "identity",
                "Referer": SITE,
            },
        )
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                status = r.status
                headers = r.headers
                stream = r
        except urllib.error.HTTPError as e:
            status = e.code
            headers = {"Content-Type": "text/plain; charset=utf-8"}
            stream = None
            body = ("Visuales Web App: el sitio respondio %s para %s"
                    % (e.code, target)).encode("utf-8")
            if e.code in (301, 302, 303, 307, 308):
                loc = e.headers.get("Location", "")
                body = ("Visuales Web App: el sitio redirigio a %s "
                        "(posible geo-bloqueo)." % loc).encode("utf-8")
        except Exception as e:  # URLError, timeout, SSL...
            self.send_error(502, "No se pudo conectar con el sitio", str(e))
            return

        if stream is None:
            self.send_response(status)
            self.send_header("Content-Type", "text/plain; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            if send_body:
                self.wfile.write(body)
            return

        self.send_response(status)
        ctype = headers.get("Content-Type", "application/octet-stream")
        clen = headers.get("Content-Length")
        self.send_header("Content-Type", ctype)
        if clen:
            self.send_header("Content-Length", clen)
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        if not send_body:
            stream.close()
            return
        try:
            while True:
                chunk = stream.read(65536)
                if not chunk:
                    break
                self.wfile.write(chunk)
        finally:
            stream.close()

    def do_GET(self):
        if self._is_proxy():
            return self._do_proxy(send_body=True)
        return super().do_GET()

    def do_HEAD(self):
        if self._is_proxy():
            return self._do_proxy(send_body=False)
        return super().do_HEAD()

    def log_message(self, fmt, *args):
        sys.stdout.write("  %s - %s\n" % (self.address_string(), fmt % args))


def main():
    addr = ("", PORT)
    httpd = ThreadingHTTPServer(addr, AppHandler)
    httpd.daemon_threads = True

    url = "http://localhost:%d" % PORT
    print("=" * 58)
    print("  VISUALES WEB APP - modo local")
    print("=" * 58)
    print("  App y proxy activos:  %s" % url)
    print("  Sirviendo desde:      %s" % APP_DIR)
    print("  Proxy del sitio:      %s  ->  %s" % (url + "/vx/", SITE))
    print("  Detener:              Ctrl+C")
    print("=" * 58)

    def _open():
        time.sleep(0.8)
        try:
            webbrowser.open(url)
        except Exception:
            pass

    threading.Thread(target=_open, daemon=True).start()

    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\n  Servidor detenido. Hasta luego!")
        httpd.server_close()


if __name__ == "__main__":
    main()

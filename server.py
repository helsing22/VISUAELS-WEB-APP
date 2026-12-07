#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Servidor de desarrollo para Visuales Web App (solo archivos estaticos).

    python server.py [puerto]

Abre http://localhost:8080 en tu navegador. Sin dependencias: solo Python 3.
La app ya no necesita proxy: buscar y navegar usa el indice incluido y las
descargas son enlaces directos al sitio original.
"""
import http.server
import socketserver
import sys

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8080


class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        '.webmanifest': 'application/manifest+json',
        '.js': 'text/javascript',
        '.mjs': 'text/javascript',
        '.svg': 'image/svg+xml',
        '.txt': 'text/plain; charset=utf-8',
    }

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()


class ThreadedServer(socketserver.ThreadingTCPServer):
    allow_reuse_address = True
    daemon_threads = True


if __name__ == '__main__':
    with ThreadedServer(('127.0.0.1', PORT), Handler) as httpd:
        print(f'Visuales Web App en http://localhost:{PORT}  (Ctrl+C para salir)')
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            pass

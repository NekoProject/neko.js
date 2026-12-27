const socket = await neko.connect('tls', '127.0.0.1', Number(neko.env.TLS_PORT));

await socket.opened;
console.log('connected');
socket.close();

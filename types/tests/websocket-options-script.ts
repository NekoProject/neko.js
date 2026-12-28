// The example of the Web Platform APIs guide. It has no import or export on purpose: such a file is
// a script, whose variables share the scope of the globals of lib.dom.
const NekoWebSocket = WebSocket as neko.WebSocketConstructor;

const ws = new NekoWebSocket('wss://example.com/ws', {
    protocols: ['chat'],
    headers: { 'Authorization': 'Bearer my-token' },
});

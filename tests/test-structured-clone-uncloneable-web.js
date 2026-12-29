import { assertUncloneable } from './helpers/uncloneable.js';

const socket = new WebSocket('ws://127.0.0.1:1');
const stream = new WebSocketStream('ws://127.0.0.1:1');
const source = new EventSource('http://127.0.0.1:1');
const worker = new Worker(URL.createObjectURL(new Blob([ '' ])));
const channel = new MessageChannel();

socket.onerror = () => {};
stream.opened.catch(() => {});
stream.closed.catch(() => {});

assertUncloneable(socket, 'WebSocket');
assertUncloneable(stream, 'WebSocketStream');
assertUncloneable(source, 'EventSource');
assertUncloneable(worker, 'Worker');
assertUncloneable(channel, 'MessageChannel');
assertUncloneable(channel.port1, 'MessagePort');
assertUncloneable(new XMLHttpRequest(), 'XMLHttpRequest');
assertUncloneable(new FileReader(), 'FileReader');
assertUncloneable(new URLPattern({ pathname: '/a' }), 'URLPattern');
assertUncloneable(navigator.userAgentData, 'NavigatorUAData');

source.close();
worker.terminate();
channel.port1.close();
channel.port2.close();

import { assertUncloneable } from './helpers/uncloneable.js';

const response = new Response('body');

assertUncloneable(response, 'Response');
assertUncloneable(response.clone(), 'Response');
assertUncloneable(new Response(null), 'Response');
assertUncloneable(Response.error(), 'Response');
assertUncloneable(Response.json({}), 'Response');
assertUncloneable(await fetch('data:,body'), 'Response');
assertUncloneable(new Request('http://localhost/'), 'Request');
assertUncloneable(new Request('http://localhost/', { method: 'POST', body: 'body' }), 'Request');
assertUncloneable(new Headers({ a: 'b' }), 'Headers');
assertUncloneable(response.headers, 'Headers');
assertUncloneable(new FormData(), 'FormData');

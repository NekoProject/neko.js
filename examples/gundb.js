/* GunDB + neko.js */

import 'https://cdn.jsdelivr.net/npm/gun/gun.js';
var gun = Gun();

gun.get('neko').put({
  name: "gundb",
  status: "works!"
});

gun.get('neko').on(function(data, key){
  console.log("update:", data);
});

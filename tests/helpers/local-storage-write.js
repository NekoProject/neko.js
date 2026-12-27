localStorage.setItem('a', 1);

const value = localStorage.getItem('a');

localStorage.removeItem('a');

const removed = localStorage.getItem('a');

localStorage.setItem('b', 2);
localStorage.clear();
console.log(value, removed, localStorage.length);

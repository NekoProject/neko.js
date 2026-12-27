const runs = Number(localStorage.getItem('runs')) + 1;

localStorage.setItem('runs', runs);
console.log(runs);

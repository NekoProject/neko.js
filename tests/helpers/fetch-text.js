const res = await fetch(neko.env.FETCH_URL);

console.log(await res.text());

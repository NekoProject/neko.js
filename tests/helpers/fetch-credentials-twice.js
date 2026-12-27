const bodies = [];

for (let i = 0; i < 2; i++) {
    const res = await fetch(neko.env.FETCH_URL, { credentials: 'include' });

    bodies.push(await res.text());
}

console.log(bodies.join(' '));

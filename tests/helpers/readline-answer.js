import { createInterface } from 'neko:readline';


const rl = createInterface({ input: neko.stdin, output: neko.stdout });
const answer = await rl.question('question? ');

rl.close();
console.log(`answer: ${answer}`);

if (neko.args.includes('--again')) {
    using next = createInterface({ input: neko.stdin, output: neko.stdout });

    console.log(`next answer: ${await next.question('again? ')}`);
}

if (neko.args.includes('--close-pending')) {
    const pending = createInterface({ input: neko.stdin, output: neko.stdout });

    setTimeout(() => pending.close(), 10);
    console.log(`closed: ${await pending.question('pending? ')}`);
}

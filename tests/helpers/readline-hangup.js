import { createInterface } from 'neko:readline';


neko.addSignalListener('SIGHUP', () => {});

const rl = createInterface({ input: neko.stdin, output: neko.stdout });
const answers = [];

for (const prompt of [ 'first? ', 'second? ', 'third? ' ]) {
    answers.push(await rl.question(prompt));
}

await neko.writeFile(neko.args.at(-1), JSON.stringify(answers));

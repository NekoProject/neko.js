import { createInterface } from 'neko:readline';


const rl = createInterface({ input: neko.stdin, output: neko.stdout });

if (neko.args.includes('--iterate')) {
    for await (const line of rl) {
        console.log(`line: ${line}`);
    }

    console.log('end');
} else {
    console.log(`answer: ${await rl.question('question? ')}`);
}

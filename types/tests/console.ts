export {};

const custom: Console = neko.createConsole({
    printer(level, args, options) {
        const indent: number = options.indent;
        const isWarn: boolean | undefined = options.isWarn;
        console.log(level.padStart(indent), args.length, isWarn);
    },
    logger(level, args, options) {
        const isWarn: boolean | undefined = options?.isWarn;
        console.log(level, args.length, isWarn);
    },
});
custom.log('x');

const printer = (level: string, args: unknown[], options: neko.ConsolePrinterOptions) => {};
neko.createConsole({ printer });
neko.createConsole({ printer, logger: (level, args) => printer(level, args, { indent: 0 }) });
neko.createConsole({ printer, logger: (level, args, options) => printer(level, args, { ...options, indent: 0 }) });

// @ts-expect-error
neko.createConsole({ printer, logger: (level, args, options) => console.log(options.isWarn) });
// @ts-expect-error
neko.createConsole({ printer, logger: (level, args, options) => console.log(options?.indent) });
// @ts-expect-error
neko.createConsole({ printer, logger: printer });
// @ts-expect-error
neko.createConsole({ logger: () => {} });

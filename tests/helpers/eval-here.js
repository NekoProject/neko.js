export const evalHere = code => eval(code);
export const evalIndirectlyHere = code => (0, eval)(code);
export const functionHere = code => new Function(code);

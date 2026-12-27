// Under GC stress everything takes CPU, so there is nothing to tell from it.
export const canMeasureCpu = navigator.userAgentData.platform === 'Linux' && !neko.env.TJS_GC_STRESS;

// User and system time of this process, in ms. Linux counts it in 1/100 s.
export async function cpuMs() {
    const stat = new TextDecoder().decode(await neko.readFile('/proc/self/stat'));
    const fields = stat.slice(stat.lastIndexOf(')') + 2).split(' ');

    return (Number(fields[11]) + Number(fields[12])) * 10;
}

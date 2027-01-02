// A link-local IPv6 address of this machine, with the network interface it needs, or undefined if there is none.
const found = neko.system.networkInterfaces.find(({ address }) => /^fe[89ab][\da-f]:/.test(address));

// Windows knows its interfaces by their number.
const zone = navigator.userAgentData.platform === 'Windows' ? found?.scopeId : found?.name;

export const linkLocalAddress = found && `${found.address}%${zone}`;

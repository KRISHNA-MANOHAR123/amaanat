import { Contract, JsonRpcProvider, isAddress } from 'ethers';

export async function checkRootAnchoredOnChainRpc(rootHex: string): Promise<boolean> {
  const rpcUrl = process.env.VITE_RPC_URL?.trim();
  const registryAddress = process.env.VITE_REGISTRY_ADDRESS?.trim();
  if (!rpcUrl || !registryAddress || !isAddress(registryAddress)) {
    return false;
  }
  try {
    const parsedRpc = new URL(rpcUrl);
    if (parsedRpc.protocol !== 'https:' && parsedRpc.protocol !== 'http:') {
      return false;
    }
    const cleanRoot = rootHex.trim().toLowerCase().replace(/^0x/, '');
    if (!/^[0-9a-f]{64}$/.test(cleanRoot)) return false;

    const provider = new JsonRpcProvider(rpcUrl);
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const registry = new Contract(
        registryAddress,
        ['function rootAnchored(bytes32) view returns (bool)'],
        provider
      );
      const checkPromise = registry.rootAnchored(`0x${cleanRoot}`) as Promise<unknown>;
      const timeoutPromise = new Promise<boolean>((resolve) => {
        timer = setTimeout(() => resolve(false), 3000);
      });
      return await Promise.race([
        checkPromise.then(
          (v) => Boolean(v),
          () => false
        ),
        timeoutPromise,
      ]);
    } finally {
      if (timer) clearTimeout(timer);
      provider.destroy();
    }
  } catch {
    return false;
  }
}

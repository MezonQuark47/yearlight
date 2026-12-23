import { Keypair, rpc } from "@stellar/stellar-sdk";
import { getNetwork, isConnected, requestAccess, signTransaction } from "@stellar/varial-sdk";
import type { Deployment, Giver } from "./chain.ts";

/** Something the person can put right themselves. The text is shown as it is. */
export class Trouble extends Error {}

/** A throwaway account with test lumens, kept in this browser so that the next gift is quicker. */
export async function testGiver(deployment: Deployment): Promise<Giver> {
  const shelf = `yearlight test account, ${deployment.network}`;
  const secret = localStorage.getItem(shelf);
  const keys = secret ? Keypair.fromSecret(secret) : Keypair.random();
  const server = new rpc.Server(deployment.rpc, { allowHttp: deployment.rpc.startsWith("http://") });
  // Test networks are wiped now and then, so a remembered account may be gone.
  const exists = secret !== null && (await server.getAccount(keys.publicKey()).then(() => true, () => false));
  if (!exists) {
    const answer = await fetch(`${deployment.friendbot}?addr=${keys.publicKey()}`);
    if (!answer.ok) throw new Trouble("The test network is not handing out test lumens right now. Please try again in a minute.");
    localStorage.setItem(shelf, keys.secret());
  }
  return { address: keys.publicKey(), signTransaction: keys };
}

/** The person's own wallet: Varial, which used to be called Freighter. */
export async function walletGiver(deployment: Deployment): Promise<Giver> {
  if (!(await isConnected()).isConnected) {
    throw new Trouble("No Stellar wallet answered. Install the Varial (Freighter) extension, or give with test lumens instead.");
  }
  const { address, error } = await requestAccess();
  if (error || !address) throw new Trouble("The wallet did not share an account. Nothing was sent.");
  const network = await getNetwork();
  if (network.networkPassphrase !== deployment.passphrase) {
    throw new Trouble(`Your wallet is on ${network.network || "another network"}. Switch it to ${NETWORK_NAMES[deployment.network]} and try again.`);
  }
  return {
    address,
    signTransaction: async (xdr, options) => {
      const signed = await signTransaction(xdr, { networkPassphrase: deployment.passphrase, address, ...options });
      if (signed.error) throw new Trouble("You closed the wallet without signing. Nothing was sent.");
      return signed;
    },
  };
}

const NETWORK_NAMES = { testnet: "Test Net", local: "your local network" };

import type { Star } from "./stars.ts";

/** One payment that reached a cause. */
export interface Gift {
  at: Date;
  lumens: number;
  from: string;
  /** The number the payment carried. Null if it was sent to the cause's plain account. */
  star: number | null;
  /** Sent straight from a wallet, not by way of the contract. */
  direct: boolean;
  transaction: string;
}

/** The parts that matter here of what Horizon, Stellar's public history service, says about a payment. */
export interface PaymentRecord {
  type: string;
  created_at: string;
  transaction_hash: string;
  asset_type?: string;
  from?: string;
  to?: string;
  to_muxed_id?: string;
  amount?: string;
  asset_balance_changes?: {
    type: string;
    asset_type: string;
    from?: string;
    to?: string;
    destination_muxed_id?: string;
    amount: string;
  }[];
}

/** Picks the lumens that came in. The first funding of an account is no gift, so it is left out. */
export function giftsTo(account: string, records: readonly PaymentRecord[]): Gift[] {
  return records.flatMap((record): Gift[] => {
    const common = { at: new Date(record.created_at), transaction: record.transaction_hash };
    if (record.type.includes("payment")) {
      if (record.to !== account || record.asset_type !== "native") return [];
      return [{ ...common, lumens: Number(record.amount), from: record.from!, star: starNumber(record.to_muxed_id), direct: true }];
    }
    return (record.asset_balance_changes ?? [])
      .filter((change) => change.type === "transfer" && change.to === account && change.asset_type === "native")
      .map((change) => ({ ...common, lumens: Number(change.amount), from: change.from!, star: starNumber(change.destination_muxed_id), direct: false }));
  });
}

const starNumber = (id: string | undefined): number | null => (id === undefined ? null : Number(id));

/** For the bookkeeping of a cause. Opens in any spreadsheet. */
export function toCsv(gifts: readonly Gift[], starOf: (number: number) => Star | undefined): string {
  const rows = gifts.map((gift) => {
    const star = gift.star === null ? undefined : starOf(gift.star);
    return [
      gift.at.toISOString(), gift.lumens, gift.star ?? "", star?.name ?? "", star?.constellation ?? "", gift.from,
      gift.direct ? "wallet" : "plate", gift.transaction,
    ];
  });
  const head = ["time (UTC)", "lumens", "star number", "star", "constellation", "from", "sent by", "transaction"];
  return [head, ...rows].map((row) => row.map(cell).join(",")).join("\r\n");
}

const cell = (value: string | number): string => (/[",\n]/.test(String(value)) ? `"${String(value).replaceAll('"', '""')}"` : String(value));

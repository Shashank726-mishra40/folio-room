/**
 * Pure integer-paise money, tax, commission, and coupon arithmetic.
 * Zero floating-point operations are used anywhere.
 */

export function divHalfUp(numerator: number, denominator: number): number {
  if (!Number.isInteger(numerator) || !Number.isInteger(denominator) || denominator <= 0) {
    throw new Error('Money division requires integer operands and positive denominator');
  }
  if (numerator >= 0) {
    return Math.floor((numerator + Math.floor(denominator / 2)) / denominator);
  }
  return -Math.floor((-numerator + Math.floor(denominator / 2)) / denominator);
}

export function mulBpsHalfUp(amountPaise: number, bps: number): number {
  return divHalfUp(amountPaise * bps, 10000);
}

export interface TaxLineSpec {
  kind: 'cgst' | 'sgst' | 'igst' | 'vat';
  rateBps: number;
  amountPaise: number;
}

export function calculateTaxForLine(params: {
  taxablePaise: number;
  country: string;
  state?: string | null;
  sellerState: string;
  indiaGstBps: number;
  intlVatBps: number;
}): { taxPaise: number; lines: TaxLineSpec[] } {
  const { taxablePaise, country, state, sellerState, indiaGstBps, intlVatBps } = params;
  if (taxablePaise <= 0) return { taxPaise: 0, lines: [] };

  const isIndia = country.trim().toUpperCase() === 'IN';
  if (isIndia) {
    if (indiaGstBps <= 0) return { taxPaise: 0, lines: [] };
    const totalGst = mulBpsHalfUp(taxablePaise, indiaGstBps);
    const sameState =
      (state || sellerState).trim().toUpperCase() === sellerState.trim().toUpperCase();
    if (sameState) {
      const halfBps = Math.floor(indiaGstBps / 2);
      const cgst = Math.floor(totalGst / 2);
      const sgst = totalGst - cgst;
      return {
        taxPaise: totalGst,
        lines: [
          { kind: 'cgst', rateBps: halfBps, amountPaise: cgst },
          { kind: 'sgst', rateBps: indiaGstBps - halfBps, amountPaise: sgst }
        ]
      };
    }
    return {
      taxPaise: totalGst,
      lines: [{ kind: 'igst', rateBps: indiaGstBps, amountPaise: totalGst }]
    };
  }

  if (intlVatBps <= 0) return { taxPaise: 0, lines: [] };
  const vat = mulBpsHalfUp(taxablePaise, intlVatBps);
  return {
    taxPaise: vat,
    lines: [{ kind: 'vat', rateBps: intlVatBps, amountPaise: vat }]
  };
}

export function calculateCommissionAndNet(
  lineTotalPaise: number,
  commissionBps: number
): { commissionPaise: number; authorNetPaise: number } {
  const bps = Math.max(0, Math.min(9000, Math.trunc(commissionBps)));
  const commissionPaise = mulBpsHalfUp(lineTotalPaise, bps);
  return {
    commissionPaise,
    authorNetPaise: lineTotalPaise - commissionPaise
  };
}

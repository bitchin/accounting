/** Цени в минимални валутни единици; закръглянето съвпада с редовете на фактурата. */
export function netUnitFromGross(gross: number, rate: number) {
  return Math.sign(gross) * Math.round(Math.abs(gross) * 100 / (100 + rate));
}
export function grossUnitFromNet(net: number, rate: number) {
  return net + Math.sign(net) * Math.round(Math.abs(net) * rate / 100);
}

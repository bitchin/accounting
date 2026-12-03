export const PAYMENT_METHODS = { bank: "Банков превод", cash: "В брой", card: "С карта", other: "Друг начин" } as const;
export type PaymentMethod = keyof typeof PAYMENT_METHODS;
export const isPaymentMethod = (value: string): value is PaymentMethod => Object.hasOwn(PAYMENT_METHODS, value);
export const paymentMethodLabel = (value: string | null | undefined) => isPaymentMethod(value ?? "") ? PAYMENT_METHODS[value as PaymentMethod] : PAYMENT_METHODS.bank;

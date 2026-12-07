/**
 * Aplica los efectos de un pago aprobado (wallet o autorización de carga).
 * Lo usan el webhook y el polling para no duplicar lógica.
 */

import { createClient } from '@supabase/supabase-js';
import { creditPurchase } from '@/lib/charging/wallet';
import { PaymentContext, PaymentStatus } from './core/payment-types';
import { getPaymentRepository, PaymentRecord } from '@/lib/database/payment-repository';

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
);

export interface ApplyApprovedExtras {
  transferNumber?: string;
  customerName?: string;
  customerIdentification?: string;
  paidAt?: Date;
  providerPayload?: Record<string, any>;
}

export interface ApplyApprovedResult {
  alreadyProcessed: boolean;
  newBalance?: number;
  minutesAfter?: number;
  authorizationCreated?: boolean;
}

export async function applyApprovedPayment(
  payment: PaymentRecord,
  extras: ApplyApprovedExtras = {}
): Promise<ApplyApprovedResult> {
  const repo = getPaymentRepository();

  if (payment.status === PaymentStatus.APPROVED) {
    return { alreadyProcessed: true };
  }

  if (payment.provider === 'deuna' && extras.transferNumber) {
    await repo.updateDeunaTransaction(payment.payment_id, {
      transferNumber: extras.transferNumber,
      webhookData: extras.providerPayload,
    });
  }

  await repo.updatePaymentStatus(payment.id, PaymentStatus.APPROVED, {
    customerName: extras.customerName,
    customerIdentification: extras.customerIdentification,
    paidAt: extras.paidAt,
  });

  if (payment.context === PaymentContext.WALLET_RECHARGE) {
    const amount = parseFloat(payment.amount.toString());
    const res = await creditPurchase(supabase, payment.user_id, amount, {
      type: 'recharge',
      description: payment.description || `Recarga vía ${payment.provider} - $${amount}`,
    });
    const balanceAfter = res.kwhAfter;
    const minutesToAdd = 0;
    const minutesAfter = 0;

    console.log('[ApplyApprovedPayment] Wallet recharged', {
      userId: payment.user_id,
      amount,
      newBalance: balanceAfter,
      minutes: minutesToAdd,
      minutesBalance: minutesAfter,
    });

    return { alreadyProcessed: false, newBalance: balanceAfter, minutesAfter };
  }

  if (payment.context === PaymentContext.DIRECT_CHARGE) {
    const chargerId = (payment.metadata as any)?.chargerId;

    if (!chargerId) {
      throw new Error('Missing chargerId in payment metadata');
    }

    await repo.createChargingAuthorization(
      payment.user_id,
      chargerId,
      payment.id,
      parseFloat(payment.amount.toString()),
      payment.provider,
    );

    console.log('[ApplyApprovedPayment] Charging authorized', {
      userId: payment.user_id,
      chargerId,
      amount: payment.amount,
    });

    return { alreadyProcessed: false, authorizationCreated: true };
  }

  return { alreadyProcessed: false };
}

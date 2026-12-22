# QuickUtilityHub PRO backend setup

This repository now contains a Supabase + Razorpay subscription integration scaffold. It is **not live** until the owner creates/configures the services, sets private secrets, deploys the functions, and completes test-mode verification.

## Prices to configure

- Monthly: INR 99, recurring every month.
- Yearly: INR 799, recurring every 12 months.

Create two subscription plans in the Razorpay Dashboard (test mode first). Store their IDs as server-side secrets; never place the Razorpay secret or Supabase service-role key in browser code or GitHub.

## 1. Create Supabase project

1. Create a project at https://supabase.com/dashboard.
2. Enable the sign-in methods you intend to support under Authentication.
3. In SQL Editor, run `migrations/202612220001_pro_memberships.sql`.
4. Copy the project URL and configure Edge Function secrets in the Supabase Dashboard.

Required function secrets:

- `SUPABASE_URL` (provided by Supabase)
- `SUPABASE_SERVICE_ROLE_KEY` (provided by Supabase; server-side only)
- `RAZORPAY_KEY_ID` (test key first)
- `RAZORPAY_KEY_SECRET` (server-side only)
- `RAZORPAY_MONTHLY_PLAN_ID`
- `RAZORPAY_YEARLY_PLAN_ID`
- `RAZORPAY_WEBHOOK_SECRET`

Do not commit secret values to this repository or send them in chat.

## 2. Create Razorpay test plans

In Razorpay Dashboard, create subscription plans:
- Monthly: amount INR 99, billing period monthly.
- Yearly: amount INR 799, billing period yearly (12 months).

Copy each plan ID into the matching Supabase secret. Use test mode until the complete flow is verified. Live payments require Razorpay account onboarding/approval and live API keys.

## 3. Deploy Edge Functions

Install and authenticate the Supabase CLI, link this project to your Supabase project, then deploy:

```sh
supabase link --project-ref YOUR_PROJECT_REF
supabase functions deploy create-pro-subscription --no-verify-jwt
supabase functions deploy razorpay-webhook --no-verify-jwt
supabase functions deploy check-pro-access --no-verify-jwt
```

These handlers validate the user's Supabase session themselves. The webhook verifies Razorpay's HMAC signature over the raw request body.

## 4. Configure Razorpay webhook

In Razorpay Dashboard webhook settings, set the endpoint to:

`https://YOUR_PROJECT_REF.supabase.co/functions/v1/razorpay-webhook`

Use the same webhook secret as `RAZORPAY_WEBHOOK_SECRET`. Subscribe to:
- `subscription.authenticated`
- `subscription.activated`
- `subscription.charged`
- `subscription.pending`
- `subscription.halted`
- `subscription.paused`
- `subscription.resumed`
- `subscription.cancelled`
- `subscription.completed`

## 5. Important launch blockers

- Add the Supabase browser URL and publishable key to a client-side sign-in UI; publishable keys are intended for browser use, service-role keys are not.
- Connect the signed-in user flow to `create-pro-subscription`, then use Razorpay Checkout to authorize the subscription.
- After webhook verification, use `check-pro-access` to display membership state.
- Every paid tool/API must enforce PRO entitlement on the server before processing. A client-side "PRO" badge or hidden button is not access control.
- Test successful payment, failed payment, cancellation, renewal, webhook retries, expired subscriptions, and user/account isolation before live launch.
- This starter does not yet implement the sign-in UI, checkout UI, customer billing portal, cancellation UI, refunds, or server-side gating of each PDF operation. Do not advertise paid access as active until those are completed and tested.

## Security notes

- Keep all secrets in Supabase Edge Function Secrets.
- Never ask a customer for an OTP, UPI PIN, card number, or bank password.
- Do not store payment credentials. Razorpay handles the payment authorization flow.
- Review privacy policy, terms, refund/cancellation policy, support contact and applicable tax/compliance requirements before taking live payments.

import { ClerkProvider, Show, SignIn } from "@clerk/react";
import VendorDashboard from './VendorDashboard';

const PUBLISHABLE_KEY = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY;

if (!PUBLISHABLE_KEY) {
  throw new Error('Missing VITE_CLERK_PUBLISHABLE_KEY in environment variables');
}

export default function VendorPortal({ vendorId }: { vendorId: string }) {
  return (
    <ClerkProvider
      publishableKey={PUBLISHABLE_KEY}
      afterSignOutUrl="/"
      signInFallbackRedirectUrl="/dashboard"
      signUpFallbackRedirectUrl="/dashboard"
    >
      <div className="min-h-screen bg-[#121110]">
        <Show when="signed-out">
          <div className="flex flex-col items-center justify-center min-h-screen bg-[#0a0a0a] p-4 gap-4">
            <a
              href="/"
              className="text-xs font-semibold text-[#9A9184] hover:text-[#E5B35C] transition-colors"
            >
              ← Back to Orderustaad
            </a>
            <SignIn
              routing="hash"
              fallbackRedirectUrl="/dashboard"
              signUpFallbackRedirectUrl="/dashboard"
            />
          </div>
        </Show>

        <Show when="signed-in">
          <VendorDashboard vendorId={vendorId} />
        </Show>
      </div>
    </ClerkProvider>
  );
}
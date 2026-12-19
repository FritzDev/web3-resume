"use client";

import { useLocale } from "next-intl";
import { useMemo, useState } from "react";
import { SiteHeader } from "@/components/site-header";
import { WalletContext, type WalletContextValue } from "@/components/wallet-provider";
import { getResumeContent } from "@/content";
import { isLocale } from "@/i18n/locale-url";
import { routing } from "@/i18n/routing";
import { POV_CHAINS } from "@/lib/chains";
import type { WalletAccount } from "@/lib/wallet/types";

/**
 * The prototype's sample address, completed to 40 hex characters. Nothing else
 * reads it: the gallery never talks to a wallet or a chain.
 */
const SAMPLE_ADDRESS = "0x7a3F0000000000000000000000000000000091cB";

function noop() {
  // A story: the connect control must be a real button, but no modal exists here.
}

/**
 * Development-only story of the connected header, like the prototype's
 * “Account menu” control. A fake wallet context lets the real `SiteHeader` show
 * its connected state without AppKit, so Playwright can test the chip, the
 * account panel and the disconnected fallback.
 */
export function HeaderStatesGallery() {
  const locale = useLocale();
  const content = getResumeContent(isLocale(locale) ? locale : routing.defaultLocale);
  const [account, setAccount] = useState<WalletAccount | null>(() => ({
    address: SAMPLE_ADDRESS as `0x${string}`,
    chainId: POV_CHAINS[0].id,
    chainName: POV_CHAINS[0].name,
    disconnect: () => setAccount(null),
  }));

  const wallet = useMemo<WalletContextValue>(
    () => ({ open: noop, reason: null, account, actions: null }),
    [account],
  );

  return (
    <main id="main" className="pov-gallery header-gallery" tabIndex={-1}>
      <div className="header-story">
        <WalletContext.Provider value={wallet}>
          <SiteHeader nav={content.nav} />
        </WalletContext.Provider>
      </div>

      <div className="wrap">
        <div className="pov-gallery-head">
          <h1>Header — connected wallet</h1>
          <p>
            The real header rendered with a sample account: the chip, the account panel and the
            connect pair it returns to after Disconnect. The address is the prototype’s.
          </p>
        </div>
      </div>
    </main>
  );
}

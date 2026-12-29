import { useEffect } from 'react';
import {
  isAccessibilityWidgetPage,
  removeAccessibilityWidget,
  syncAccessibilityWidget,
} from '../../../lib/accessibilityWidget';

interface SwapDetail {
  to?: { pathname?: string };
}


export default function AccessibilityWidget() {
  useEffect(() => {
    const pathOf = () => window.location.pathname;
    const sync = () => syncAccessibilityWidget(pathOf());

    const onBeforeSwap = (event: Event) => {
      const to = (event as CustomEvent<SwapDetail>).detail?.to?.pathname;
      if (to && !isAccessibilityWidgetPage(to)) removeAccessibilityWidget();
    };
    const onPageLoad = () => sync();

    sync();
    document.addEventListener('astro:before-swap', onBeforeSwap);
    document.addEventListener('astro:page-load', onPageLoad);

    return () => {
      document.removeEventListener('astro:before-swap', onBeforeSwap);
      document.removeEventListener('astro:page-load', onPageLoad);
      
      
      if (!isAccessibilityWidgetPage(pathOf())) removeAccessibilityWidget();
    };
  }, []);

  return null;
}

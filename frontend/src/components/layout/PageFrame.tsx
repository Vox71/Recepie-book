import { Outlet } from 'react-router-dom';

import SiteFooter from './SiteFooter';
import SiteHeader from './SiteHeader';
import styles from './Layout.module.css';

import type { LayoutVariantProps } from './LayoutTypes';

export type {
  LayoutVariant as PageVariant,
  LayoutVariantProps as PageFrameProps,
} from './LayoutTypes';

/**
 * Common frame of every page: header, the page itself and the footer.
 * The variant picks the header/footer of the login screen or of the app.
 * The page inside <main> stretches, so the footer stays at the bottom.
 */
export default function PageFrame({ variant }: LayoutVariantProps) {
  return (
    <div className={styles.page}>
      <SiteHeader variant={variant} />
      <main className={styles.main}>
        <Outlet />
      </main>
      <SiteFooter variant={variant} />
    </div>
  );
}

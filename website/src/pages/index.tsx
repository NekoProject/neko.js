import type {ReactNode} from 'react';
import Link from '@docusaurus/Link';
import useDocusaurusContext from '@docusaurus/useDocusaurusContext';
import Layout from '@theme/Layout';

import styles from './index.module.css';

export default function Home(): ReactNode {
  return (
    <Layout
      title="A nimble JavaScript runtime"
      description="neko.js is a small and powerful JavaScript runtime built on QuickJS-ng and libuv.">
      <main className={styles.main}>
        <h1 className={styles.title}>neko.js</h1>
        <p className={styles.subtitle}>A nimble JavaScript runtime.</p>
        <Link
          className={styles.cta}
          to="/docs/getting-started">
          Get Started
        </Link>
      </main>
    </Layout>
  );
}

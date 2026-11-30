// @ts-check
import { execSync } from 'node:child_process';
import { defineConfig } from 'astro/config';
import tailwindcss from '@tailwindcss/vite';
import sitemap from '@astrojs/sitemap';
import cloudflare from '@astrojs/cloudflare';

import react from '@astrojs/react';
import { FRAMEWORK_CONFIGS } from './src/data/framework-configs.ts';

function getLastUpdated() {
    try {
        const gitDate = execSync('git log -1 --format=%cI').toString().trim();
        const date = new Date(gitDate);
        return date.toLocaleDateString('en-US', {
            year: 'numeric',
            month: 'short',
            day: 'numeric',
            hour: 'numeric',
            minute: '2-digit',
            timeZoneName: 'short',
        });
    } catch {
        return '';
    }
}

// https://astro.build/config
export default defineConfig({
    site: 'https://myctrl.tools',
    output: 'static',
    session: false,
    adapter: cloudflare({
        imageService: 'compile',
        prerenderEnvironment: 'node',
    }),
    integrations: [
        react(),
        sitemap({
            filter: (page) => !page.includes('/api/') && !page.includes('/data/') && !page.includes('/offline/'),
        }),
    ],

    // Performance optimizations
    build: {
        concurrency: 8,
        inlineStylesheets: 'auto',
    },

    vite: {
        plugins: [tailwindcss()],
        define: {
            __BUILD_LAST_UPDATED__: JSON.stringify(getLastUpdated()),
            // Navigation only needs display names, including when favorites are opened offline.
            __FRAMEWORK_NAMES__: JSON.stringify(Object.fromEntries(
                Object.values(FRAMEWORK_CONFIGS).map(({ id, name }) => [id, name]),
            )),
        },
        optimizeDeps: {
            exclude: ['dexie'],
        },
        ssr: {
            noExternal: ['lucide-react'],
        },
        build: {
            minify: 'esbuild',
            cssMinify: 'lightningcss',
        },
    },
});

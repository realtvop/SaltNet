import antfu from "@antfu/eslint-config";

// Packages and path styles that platform-neutral code (shared/core) must never import.
const frameworkOnlyModules = ["vue", "vue-router", "pinia", "mdui", "localforage"];

function coreImportRestrictions({ allowNodeBuiltins }) {
    return [
        "error",
        {
            paths: frameworkOnlyModules.map(name => ({
                name,
                message: "shared/core must not depend on the web framework or browser storage.",
            })),
            patterns: [
                {
                    group: frameworkOnlyModules.map(name => `${name}/*`),
                    message: "shared/core must not depend on the web framework or browser storage.",
                },
                {
                    group: ["@/*", "@core/*"],
                    message: "shared/core must use relative imports, not the web app aliases.",
                },
                {
                    group: ["**/src/**", "**/cli/**"],
                    message: "shared/core must not import from src/ or cli/.",
                },
                ...(allowNodeBuiltins
                    ? []
                    : [
                          {
                              group: ["node:*"],
                              message:
                                  "shared/core must run in browsers and Workers, not just Node.",
                          },
                      ]),
            ],
        },
    ];
}

// esquery regex literals cannot contain a bare slash, so a subpath import is matched as \u002f.
const frameworkImportSelector = `/^(${frameworkOnlyModules.join("|")})(\\u002f|$)/`;

// Prettier owns formatting in the newer packages; these ESLint stylistic rules would
// otherwise contradict its output (for example `} else {` versus `}\nelse {`).
const prettierOwnedFormattingRules = Object.fromEntries(
    [
        "antfu/consistent-list-newline",
        "antfu/if-newline",
        "style/arrow-parens",
        "style/brace-style",
        "style/comma-dangle",
        "style/indent",
        "style/indent-binary-ops",
        "style/member-delimiter-style",
        "style/multiline-ternary",
        "style/operator-linebreak",
        "style/quote-props",
    ].map(rule => [rule, "off"])
);

export default antfu(
    {
        vue: true,
        typescript: true,

        formatters: {
            css: true,
            html: true,
        },

        // 自定义规则
        rules: {
            // 允许 console.error 和 console.warn（用于生产环境调试）
            "no-console": ["warn", { allow: ["warn", "error"] }],

            // Vue 相关
            "vue/block-order": ["error", { order: ["script", "template", "style"] }],
            "vue/component-name-in-template-casing": ["error", "kebab-case"],
            "vue/multi-word-component-names": "off", // 允许单词组件名

            // TypeScript 相关
            "@typescript-eslint/no-explicit-any": "warn", // 警告但不报错
            "unused-imports/no-unused-vars": "warn",

            // 代码风格
            "style/indent": ["error", 4], // 4 空格缩进
            "style/quotes": ["error", "double"], // 双引号
            "style/semi": ["error", "always"], // 分号
        },

        // 忽略文件
        ignores: [
            "dist",
            "node_modules",
            "sync-worker/**",
            "**/*.md",
            "public",
            ".claude",
            "eslint-suppressions.json",
            // 脚本生成的紧凑数据，格式不由 ESLint 管
            "shared/core/collection/additionalCollections.json",
            "shared/core/map/maps.json",
            "shared/core/fixtures/*.json",
            // antfu 默认忽略所有叫 output 的目录（构建产物），但 CLI 的这两个目录是源码和测试
            "!cli/src/output/",
            "!cli/tests/output/",
        ],
    },
    {
        // shared/core 是网页端和 CLI 共用的纯领域核心：不能依赖 Vue、MDUI、localForage、DOM 或 src/
        name: "saltnet/shared-core-boundary",
        files: ["shared/core/**/*.{ts,tsx}"],
        rules: {
            ...prettierOwnedFormattingRules,
            "no-restricted-imports": coreImportRestrictions({ allowNodeBuiltins: false }),
            "no-restricted-syntax": [
                "error",
                {
                    selector: `ImportExpression[source.value=${frameworkImportSelector}]`,
                    message: "shared/core must not depend on the web framework or browser storage.",
                },
                {
                    selector: "MemberExpression[object.type='MetaProperty'][property.name='env']",
                    message:
                        "shared/core must not read import.meta.env; take configuration as arguments.",
                },
            ],
        },
    },
    {
        name: "saltnet/cloud-sync",
        files: [
            "src/components/integrations/sync/**/*.{ts,vue}",
            "src/components/app/appSettings.ts",
            "src/components/data/user/favoriteIdentity.ts",
            "src/stores/sync.ts",
        ],
        rules: {
            ...prettierOwnedFormattingRules,
            "vue/html-indent": "off",
            "vue/operator-linebreak": "off",
            "format/prettier": "off",
            // MDUI dialogs use native named slots.
            "vue/no-deprecated-slot-attribute": "off",
        },
    },
    {
        name: "saltnet/web-prettier-indentation",
        files: [
            "src/App.vue",
            "src/components/data/chart/ChartInfo.vue",
            "src/pages/songs.vue",
            "src/pages/settings.vue",
        ],
        rules: { "style/indent": "off", "vue/html-indent": "off" },
    },
    {
        name: "saltnet/settings-styles",
        files: [
            "src/pages/settings.vue/**",
            "src/components/integrations/sync/SyncSettings.vue/**",
        ],
        rules: { "format/prettier": "off" },
    },
    {
        name: "saltnet/sync-storage",
        files: [
            "src/components/app/shared.ts",
            "src/components/data/user/scoreHistory/repository.ts",
        ],
        rules: prettierOwnedFormattingRules,
    },
    {
        // CLI 包由 Prettier 格式化；它跑在 Node 里，可以用 node: 内置模块。
        // Prettier 会给含双引号的字符串改用单引号、把十六进制数字写成小写，
        // 这两处正好和 style/quotes、unicorn/number-literal-case 相反。
        name: "saltnet/cli",
        files: ["cli/**/*.{ts,mjs}"],
        rules: {
            ...prettierOwnedFormattingRules,
            "style/quotes": "off",
            "unicorn/number-literal-case": "off",
        },
    },
    {
        // 配置文件本身由 Prettier 格式化
        name: "saltnet/prettier-owned-config",
        files: ["eslint.config.js"],
        rules: prettierOwnedFormattingRules,
    },
    {
        // 新包里的 JSON（tsconfig、package.json 等）同样由 Prettier 格式化，缩进是 4 空格
        name: "saltnet/prettier-owned-json",
        files: ["shared/core/**/*.json", "cli/**/*.json"],
        rules: {
            "antfu/consistent-list-newline": "off",
            "jsonc/indent": "off",
            "jsonc/key-spacing": "off",
            "jsonc/object-curly-spacing": "off",
            "jsonc/sort-keys": "off",
        },
    },
    {
        name: "saltnet/workspace-package",
        files: ["package.json"],
        rules: { "jsonc/indent": ["error", 4] },
    },
    {
        name: "saltnet/workspace-yaml",
        files: ["pnpm-workspace.yaml", ".github/workflows/sync-worker.yml"],
        rules: {
            "yaml/indent": ["error", 4, { indicatorValueIndent: 2 }],
            "yaml/quotes": ["error", { prefer: "double" }],
            "yaml/plain-scalar": "off",
        },
    },
    {
        // 测试可以用 node 内置模块读固定数据
        name: "saltnet/shared-core-tests",
        files: ["shared/core/**/*.test.ts"],
        rules: {
            "no-restricted-imports": coreImportRestrictions({ allowNodeBuiltins: true }),
        },
    }
);

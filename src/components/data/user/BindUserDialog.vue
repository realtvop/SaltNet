<template>
    <mdui-dialog
        ref="dialogRef"
        headline=""
        description=""
        @open.self="markDialogOpen"
        @close.self="handleClose"
        close-on-esc
    >
        <mdui-top-app-bar slot="header">
            <mdui-button-icon icon="close" @click="requestClose"></mdui-button-icon>
            <mdui-top-app-bar-title>编辑用户绑定</mdui-top-app-bar-title>
            <mdui-button variant="text" @click="handleSave">保存</mdui-button>
        </mdui-top-app-bar>

        <mdui-text-field
            label="备注名(选填)"
            :value="localUser.remark ?? ''"
            @input="localUser.remark = $event.target.value || null"
            placeholder="用于显示的自定义名称"
            autocapitalize="off"
            autocomplete="off"
            autocorrect="off"
            spellcheck="false"
            clearable
        ></mdui-text-field>

        <div class="server-row">
            <template v-if="isEditingNewUser">
                <span>区服（保存后不可修改）</span>
                <mdui-segmented-button-group
                    full-width
                    selects="single"
                    :value="server"
                    @change="handleServerChange"
                >
                    <mdui-segmented-button
                        v-for="item in SELECTABLE_SERVERS"
                        :key="item"
                        :value="item"
                    >
                        {{ getGameServerName(item) }}
                    </mdui-segmented-button>
                </mdui-segmented-button-group>
            </template>
            <template v-else>
                <span>区服</span>
                <span>{{ getGameServerName(server) }}</span>
            </template>
        </div>

        <template v-if="server === 'intl' && isSegaIdEnabled">
            <mdui-text-field
                label="SEGA ID(选填)"
                :value="segaId"
                @input="segaId = $event.target.value"
                autocapitalize="off"
                autocomplete="off"
                autocorrect="off"
                spellcheck="false"
                clearable
            ></mdui-text-field>
            <mdui-text-field
                label="SEGA ID 密码"
                type="password"
                toggle-password
                :value="segaPassword"
                @input="segaPassword = $event.target.value"
                helper="明文保存在本机，不会同步或备份；更新时发到 SaltNet 服务器登录 NET"
                autocomplete="new-password"
            ></mdui-text-field>
        </template>

        <mdui-text-field
            v-if="server !== 'cn' && isMaishiftEnabled"
            label="maishift 用户名(选填)"
            :value="maishiftHandle"
            @input="maishiftHandle = $event.target.value"
            helper="需要在 maishift 公开个人主页"
            autocapitalize="off"
            autocomplete="off"
            autocorrect="off"
            spellcheck="false"
            clearable
        ></mdui-text-field>

        <template v-if="server === 'cn'">绑定账号：</template>
        <mdui-tabs v-if="server === 'cn'">
            <mdui-tab value="divingFish">水鱼</mdui-tab>
            <mdui-tab-panel slot="panel" value="divingFish">
                <template v-if="localUser.divingFish?.auth">
                    <p class="binding-status">
                        已授权水鱼账号{{
                            localUser.divingFish.auth.username
                                ? `：${localUser.divingFish.auth.username}`
                                : ""
                        }}
                    </p>
                    <mdui-button full-width variant="text" @click="unbindDivingFishAccount">
                        解除水鱼授权
                    </mdui-button>
                </template>
                <mdui-button v-else full-width @click="showDivingFishPairing = true">
                    授权水鱼账号
                </mdui-button>
                <mdui-text-field
                    v-if="localUser.divingFish"
                    label="水鱼用户名"
                    :value="localUser.divingFish.name ?? ''"
                    @input="localUser.divingFish.name = $event.target.value || null"
                    :disabled="Boolean(localUser.divingFish.importToken)"
                    :helper="
                        localUser.divingFish.importToken
                            ? '改用Token获取'
                            : '只能读取公开的 B50，完整成绩请授权水鱼账号'
                    "
                    autocapitalize="off"
                    autocomplete="off"
                    autocorrect="off"
                    spellcheck="false"
                    :clearable="!localUser.divingFish.importToken"
                ></mdui-text-field>
                <mdui-text-field
                    v-if="localUser.divingFish"
                    label="水鱼成绩导入 Token"
                    :value="localUser.divingFish.importToken ?? ''"
                    @input="handleImportTokenInput"
                    autocapitalize="off"
                    autocomplete="off"
                    autocorrect="off"
                    spellcheck="false"
                    clearable
                ></mdui-text-field>
            </mdui-tab-panel>

            <mdui-tab value="lxns">落雪</mdui-tab>
            <mdui-tab-panel slot="panel" value="lxns">
                <mdui-button full-width :disabled="isStartingLXNS" @click="startBindingLXNS">
                    {{ userLXNSBindStatus ? "换绑" : "绑定" }}落雪帐号
                </mdui-button>
                <mdui-button full-width variant="text" @click="openLXNSRecovery">
                    继续落雪授权
                </mdui-button>
                <mdui-button
                    full-width
                    variant="text"
                    @click="unbindLXNS"
                    v-if="userLXNSBindStatus"
                >
                    解绑
                </mdui-button>
            </mdui-tab-panel>

            <mdui-tab value="inGame">国服 NET</mdui-tab>
            <mdui-tab-panel slot="panel" value="inGame">
                <mdui-list-item headline="从国服 NET 同步成绩">
                    <span slot="description">直接从游戏内获取成绩</span>
                    <mdui-switch
                        slot="end-icon"
                        :checked="localUser.inGame?.enabled ?? false"
                        @change="handleEnabledChange"
                    ></mdui-switch>
                </mdui-list-item>
                <br />
                <template v-if="localUser.inGame?.enabled">
                    <mdui-list-item headline="默认快速更新">
                        <span slot="description">
                            无需每次获取二维码登录
                            <br />
                            只能更新达成率和 DX 分数
                            <br />
                            未启用第一次需要扫码，
                            <br />
                            后续可选快速更新
                        </span>
                        <mdui-switch
                            slot="end-icon"
                            :checked="localUser.inGame?.useFastUpdate ?? false"
                            @change="handleFastUpdateChange"
                        ></mdui-switch>
                    </mdui-list-item>
                    <br v-if="localUser.inGame?.useFastUpdate" />
                    <div class="userid-textfield" v-if="localUser.inGame?.useFastUpdate">
                        <mdui-text-field
                            v-if="localUser.inGame"
                            label="舞萌 UserID 右侧绑定"
                            placeholder="未绑定"
                            type="password"
                            :value="localUser.inGame.id ?? ''"
                            @input="
                                localUser.inGame.id = $event.target.value
                                    ? parseInt($event.target.value)
                                    : null
                            "
                            autocapitalize="off"
                            autocomplete="off"
                            autocorrect="off"
                            spellcheck="false"
                            disabled
                        ></mdui-text-field>
                        <mdui-button-icon icon="edit" @click="bindInGame"></mdui-button-icon>
                    </div>
                </template>
            </mdui-tab-panel>
        </mdui-tabs>
    </mdui-dialog>
    <lxns-oauth-dialog
        v-model="showLXNSOAuth"
        :authorization="lxnsAuthorization"
        @complete="requestClose"
    />
    <diving-fish-pairing-dialog
        v-model="showDivingFishPairing"
        :binding-label="divingFishBindingLabel"
        @authorized="saveDivingFishAuth"
    />
</template>

<script setup lang="ts">
    import { ref, watch, nextTick, toRaw, computed } from "vue";
    import { markDialogOpen, markDialogClosed } from "@/components/app/router";
    import { getUserServer, type User } from "@core/user/type";
    import { DEFAULT_GAME_SERVER, type GameServer } from "@core/music/type";
    import { getGameServerName } from "@core/music/server";
    import { normalizeMaishiftHandle } from "@core/integrations/maishift/client";
    import type { DivingFishAuth } from "@core/integrations/diving-fish/type";
    import { confirm, prompt, snackbar } from "mdui";
    import { postAPIJSON, SaltAPIEndpoints } from "@/components/integrations/SaltNet";
    import { initLXNSOAuth } from "@/components/integrations/lxns";
    import { isMaishiftEnabled } from "@/components/integrations/maishift";
    import { getSegaId, isSegaIdEnabled } from "@/components/integrations/net/credentials";
    import { useShared } from "@/components/app/shared";
    import { createUserUid } from "@/components/data/user/scoreHistory";
    import LxnsOauthDialog from "@/components/integrations/lxns/LXNSOAuthDialog.vue";
    import DivingFishPairingDialog from "@/components/integrations/diving-fish/DivingFishPairingDialog.vue";
    import { revokeDivingFishPairing } from "@/components/integrations/diving-fish/oauth";

    const props = defineProps<{
        modelValue: boolean;
        user: User | null;
        userIndex: number | null;
        isEditingNewUser: boolean;
        isFirstUser: boolean;
    }>();

    const emit = defineEmits(["update:modelValue", "save", "delete", "created"]);

    const shared = useShared();
    const dialogRef = ref<any>(null);

    const localUser = ref<Partial<User>>({});
    // 日服还没有人验收，先不开放
    const SELECTABLE_SERVERS: GameServer[] = ["cn", "intl"];
    const pickedServer = ref<GameServer>(DEFAULT_GAME_SERVER);
    const server = computed(() =>
        props.isEditingNewUser ? pickedServer.value : getUserServer(props.user)
    );
    // Kept out of localUser, which is the stored user itself: closing the dialog drops the edit.
    const maishiftHandle = ref("");
    const segaId = ref("");
    const segaPassword = ref("");
    const isStartingLXNS = ref(false);
    const showLXNSOAuth = ref(false);
    const lxnsAuthorization = ref<{ url: string; state: string } | null>(null);
    const showDivingFishPairing = ref(false);

    const ensureUserSettings = (user: Partial<User>) => {
        if (!user.settings) {
            user.settings = { manuallyUpdate: false } as User["settings"];
            return;
        }
        if (user.settings.manuallyUpdate === undefined) user.settings.manuallyUpdate = false;
    };

    const ensureInGame = (user: Partial<User>) => {
        if (!user.inGame) {
            user.inGame = { name: null, id: null, enabled: false, useFastUpdate: false };
            return;
        }
        if (user.inGame.enabled === undefined) user.inGame.enabled = false;
        if (user.inGame.useFastUpdate === undefined) user.inGame.useFastUpdate = false;
    };

    watch(
        () => props.user,
        newUser => {
            if (newUser) {
                localUser.value = toRaw(newUser);
                if (!localUser.value.divingFish) {
                    localUser.value.divingFish = { name: null, importToken: null };
                }
                ensureInGame(localUser.value);
                if (!localUser.value.lxns) {
                    localUser.value.lxns = { auth: null, name: null, id: null };
                }
                ensureUserSettings(localUser.value);
            } else {
                localUser.value = {
                    divingFish: { name: null, importToken: null },
                    inGame: { name: null, id: null, enabled: false, useFastUpdate: false },
                    lxns: { auth: null, name: null, id: null },
                    settings: { manuallyUpdate: false },
                };
            }
        },
        { immediate: true, deep: true }
    );

    // Refresh token assumed valid for 30 days after access token expiration
    const REFRESH_TOKEN_LIFETIME_MS = 30 * 24 * 60 * 60 * 1000;

    const userLXNSBindStatus = computed(() => {
        if (!localUser.value.lxns || !localUser.value.lxns.auth) return false;
        if (localUser.value.lxns.auth.expiresAt! + REFRESH_TOKEN_LIFETIME_MS > Date.now())
            return true;
        return false;
    });

    watch(
        () => props.modelValue,
        async newValue => {
            if (newValue) {
                pickedServer.value = DEFAULT_GAME_SERVER;
                maishiftHandle.value = props.user?.maishift?.handle ?? "";
                const saved = getSegaId(props.user);
                segaId.value = saved?.sid ?? "";
                segaPassword.value = saved?.password ?? "";
            } else {
                segaPassword.value = "";
            }
            await nextTick();
            if (dialogRef.value) {
                dialogRef.value.open = newValue;
            }
        }
    );

    const handleClose = (event: Event) => {
        markDialogClosed(event);
        if (props.modelValue) emit("update:modelValue", false);
    };

    const requestClose = () => {
        emit("update:modelValue", false);
    };

    const handleImportTokenInput = (event: Event) => {
        const val = (event.target as HTMLInputElement).value?.trim() || null;
        if (localUser.value.divingFish) {
            localUser.value.divingFish.importToken = val;
        }
    };

    const handleServerChange = (event: Event) => {
        const group = event.target as HTMLInputElement;
        const picked = SELECTABLE_SERVERS.find(item => item === group.value);
        // 再点已选的一项会取消选中，这里把它选回来
        if (picked) pickedServer.value = picked;
        else group.value = pickedServer.value;
    };

    function saveUser() {
        const typedHandle = server.value === "cn" ? "" : maishiftHandle.value.trim();
        const handle = typedHandle ? normalizeMaishiftHandle(typedHandle) : null;
        if (typedHandle && !handle) {
            snackbar({ message: "maishift 用户名无效", autoCloseDelay: 2000 });
            return;
        }
        const sid = segaId.value.trim();
        const canSignIn = isSegaIdEnabled && server.value === "intl";
        if (canSignIn && Boolean(sid) !== Boolean(segaPassword.value)) {
            snackbar({ message: "请同时填写 SEGA ID 和密码", autoCloseDelay: 2000 });
            return;
        }
        // 现有的绑定方式都只有国服成绩
        if (server.value !== "cn") {
            localUser.value.divingFish = { name: null, importToken: null };
            localUser.value.lxns = { auth: null, name: null, id: null };
            localUser.value.inGame = { name: null, id: null, enabled: false, useFastUpdate: false };
        }
        ensureUserSettings(localUser.value);
        ensureInGame(localUser.value);
        emit("save", {
            server: server.value,
            remark: localUser.value.remark ?? null,
            divingFish: {
                name: localUser.value.divingFish?.importToken
                    ? null
                    : (localUser.value.divingFish?.name ?? null),
                importToken: localUser.value.divingFish?.importToken ?? null,
                auth: localUser.value.divingFish?.auth ?? null,
            },
            lxns: {
                auth: localUser.value.lxns?.auth ?? null,
                name: localUser.value.lxns?.name ?? null,
                id: localUser.value.lxns?.id ?? null,
            },
            inGame: {
                id: localUser.value.inGame?.id ?? null,
                enabled: localUser.value.inGame?.enabled ?? false,
                useFastUpdate: localUser.value.inGame?.useFastUpdate ?? false,
            },
            maishift: handle ? { handle } : null,
            // 单独保存在本机，不写进用户数据；undefined 表示不改动
            segaId: canSignIn ? (sid ? { sid, password: segaPassword.value } : null) : undefined,
            settings: {
                manuallyUpdate: localUser.value.settings?.manuallyUpdate ?? false,
            },
        });
        requestClose();
    }

    const handleFastUpdateChange = (event: Event) => {
        ensureInGame(localUser.value);
        localUser.value.inGame!.useFastUpdate = (event.target as HTMLInputElement).checked;
    };

    const handleEnabledChange = (event: Event) => {
        ensureInGame(localUser.value);
        localUser.value.inGame!.enabled = (event.target as HTMLInputElement).checked;
    };

    const handleSave = () => {
        saveUser();
    };

    function bindInGame() {
        void prompt({
            headline: "绑定用户",
            description: "输入二维码扫描结果或复制的二维码页面链接。该操作不会尝试登录您的帐户。",
            confirmText: "绑定",
            cancelText: "取消",
            closeOnEsc: true,
            closeOnOverlayClick: true,
            onOpen: markDialogOpen,
            onClose: markDialogClosed,
            onConfirm: async (value: string) => {
                if (value) {
                    const id = parseInt(value);
                    if (!isNaN(id)) {
                        if (!localUser.value.inGame)
                            localUser.value.inGame = { name: null, id: null };
                        localUser.value.inGame.id = id;
                        return;
                    } else {
                        if (value.startsWith("SGWCMAID") && value.length === 84)
                            return await getUserIdFromQRCode(value);
                        if (value.startsWith("http")) {
                            const matches = value.match(/MAID.{0,76}/g);
                            if (matches && matches[0]) return await getUserIdFromQRCode(matches[0]);
                            else
                                snackbar({
                                    message: "二维码/链接解析失败，请检查是否正确",
                                    autoCloseDelay: 1000,
                                });
                        }
                        snackbar({
                            message: "二维码/链接解析失败，请检查是否正确",
                            autoCloseDelay: 1000,
                        });
                    }
                }
            },
        }).catch(() => undefined);
    }

    function getUserIdFromQRCode(qrCode: string) {
        qrCode = qrCode.slice(-64);
        return postAPIJSON(SaltAPIEndpoints.GetQRInfo, { qrCode } as Record<string, unknown>)
            .then(data => {
                if (data.errorID === 0) {
                    localUser.value.inGame ??= { name: null, id: null };
                    localUser.value.inGame.id = data.userID;
                } else {
                    snackbar({
                        message: "二维码/链接解析失败，请检查二维码是否正确",
                        autoCloseDelay: 1000,
                    });
                }
            })
            .catch((e: Error) => {
                console.error("Failed to read the QR code:", e);
                snackbar({ message: e.message, autoCloseDelay: 3000 });
            });
    }

    async function startBindingLXNS() {
        if (isStartingLXNS.value) return;
        isStartingLXNS.value = true;
        try {
            let targetIndex: number;
            if (props.isEditingNewUser) {
                shared.users.push({
                    uid: createUserUid(),
                    server: "cn",
                    remark: localUser.value.remark ?? null,
                    divingFish: {
                        name: localUser.value.divingFish?.name ?? null,
                        importToken: localUser.value.divingFish?.importToken ?? null,
                        auth: localUser.value.divingFish?.auth ?? null,
                    },
                    lxns: { auth: null, name: null, id: null },
                    inGame: {
                        id: localUser.value.inGame?.id ?? null,
                        enabled: localUser.value.inGame?.enabled ?? false,
                        useFastUpdate: localUser.value.inGame?.useFastUpdate ?? false,
                    },
                    settings: {
                        manuallyUpdate: localUser.value.settings?.manuallyUpdate ?? false,
                    },
                    data: { updateTime: null, name: null, rating: null },
                });
                targetIndex = shared.users.length - 1;
                // The dialog stays open, so it goes on editing this user instead of adding another.
                emit("created", targetIndex);
            } else {
                targetIndex = props.userIndex!;
            }
            const authorization = await initLXNSOAuth(targetIndex);
            lxnsAuthorization.value = authorization;
            showLXNSOAuth.value = true;
            // A browser may block this because of the wait above; the dialog's button opens it then.
            window.open(authorization.url, "_blank", "noopener");
        } catch (error) {
            console.error("Failed to start LXNS authorization:", error);
            snackbar({
                message: error instanceof Error ? error.message : "无法开始落雪授权，请重试",
                autoCloseDelay: 3000,
            });
        } finally {
            isStartingLXNS.value = false;
        }
    }
    const divingFishBindingLabel = computed(() => {
        // The dialog's draft is partial until a user is loaded or saved.
        const user = localUser.value;
        const name =
            user.remark ||
            user.data?.name ||
            user.inGame?.name ||
            user.divingFish?.name ||
            (user.inGame?.id ? String(user.inGame.id) : "");
        return (name ? `SaltNet · ${name}` : "SaltNet").slice(0, 64);
    });

    /** The stored user being edited; a new user has none until it is saved. */
    function storedUser(): User | undefined {
        if (props.isEditingNewUser || !localUser.value.uid) return undefined;
        return shared.users.find(user => user.uid === localUser.value.uid);
    }

    async function saveDivingFishAuth(auth: DivingFishAuth) {
        localUser.value.divingFish = { name: null, ...localUser.value.divingFish, auth };
        const user = storedUser();
        if (user) {
            user.divingFish = { ...user.divingFish, auth };
            await shared.persistUsers();
        }
        snackbar({ message: "水鱼授权成功！", autoCloseDelay: 1000 });
    }

    function unbindDivingFishAccount() {
        void confirm({
            headline: "确认解除水鱼授权？",
            description: "SaltNet 会通知水鱼撤销授权，您可以稍后重新授权",
            confirmText: "解除",
            cancelText: "取消",
            closeOnEsc: true,
            closeOnOverlayClick: true,
            onOpen: markDialogOpen,
            onClose: markDialogClosed,
            onConfirm: () => {
                const user = storedUser();
                const auth = user?.divingFish.auth ?? localUser.value.divingFish?.auth;
                if (localUser.value.divingFish) localUser.value.divingFish.auth = null;
                if (user) {
                    user.divingFish = { ...user.divingFish, auth: null };
                    void shared.persistUsers();
                }
                if (auth) void revokeDivingFishPairing(auth);
                snackbar({ message: "已解除水鱼授权", autoCloseDelay: 1000 });
                return true;
            },
        }).catch(() => undefined);
    }

    function openLXNSRecovery() {
        lxnsAuthorization.value = null;
        showLXNSOAuth.value = true;
    }

    function unbindLXNS() {
        void confirm({
            headline: "确认解绑落雪帐号？",
            description: "您可以稍后重新绑定",
            confirmText: "解绑",
            cancelText: "取消",
            closeOnEsc: true,
            closeOnOverlayClick: true,
            onOpen: markDialogOpen,
            onClose: markDialogClosed,
            onConfirm: () => {
                localUser.value.lxns = { auth: null, name: null, id: null };
                snackbar({ message: "已解绑落雪帐号", autoCloseDelay: 1000 });
                return true;
            },
        }).catch(() => undefined);
    }
</script>

<style scoped>
    .binding-status {
        margin: 8px 0;
    }

    mdui-text-field {
        display: block;
        margin-bottom: 16px;
    }

    .server-row {
        display: flex;
        flex-wrap: wrap;
        justify-content: space-between;
        gap: 0.5rem;
        margin-bottom: 1rem;
    }

    .server-row mdui-segmented-button-group {
        width: 100%;
    }

    .switch-container {
        display: flex;
        align-items: center;
        gap: 8px;
        margin-bottom: 16px;
        padding: 0 2px;
        justify-content: space-between;
    }
    .switch-description {
        display: flex;
        flex-direction: column;
        gap: 4px;
    }
    .userid-textfield {
        display: flex;
        align-items: center;
        width: 100%;
        margin-bottom: 16px;
    }
    .userid-textfield mdui-text-field {
        width: calc(100% - 3rem);
        margin-bottom: 0px;
        margin-right: 0.5rem;
    }

    mdui-tabs {
        --mdui-color-surface: #6cf;
    }
    mdui-tab-panel {
        padding-top: 1rem;
    }

    .saltnet-buttons {
        display: flex;
        flex-direction: column;
        gap: 8px;
        margin-bottom: 16px;
    }
</style>

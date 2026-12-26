<script lang="ts">
    import type { ProfileCardKind } from "@core/user/profileCard";
    import { CollectionKind } from "@core/collection/type";

    const sessionRandom: Record<ProfileCardKind, number> = {
        [CollectionKind.Icon]: Math.random(),
        [CollectionKind.Plate]: Math.random(),
        [CollectionKind.Title]: Math.random(),
        [CollectionKind.Frame]: Math.random(),
    };
</script>

<script setup lang="ts">
    import { getProfileCardData } from "@core/user/profileCard";
    import { type User, getUserDisplayName, getUserServer } from "@core/user/type";
    import { computed, onMounted, ref, toRaw } from "vue";
    import { useRouter } from "vue-router";
    import { markDialogOpen, markDialogClosed } from "@/components/app/router";
    import { usesMaishift } from "@/components/integrations/maishift";
    import {
        setSegaId,
        usesSegaId,
        type SegaIdCredentials,
    } from "@/components/integrations/net/credentials";
    import {
        frames,
        getCollectionDataAsync,
        icons,
        plates,
        titles,
    } from "@/components/data/collection";
    import ProfileCard from "@/components/data/user/ProfileCard.vue";
    import RatingPlate from "@/components/data/user/RatingPlate.vue";
    import type { GameServer } from "@core/music/type";
    import BindUserDialog from "@/components/data/user/BindUserDialog.vue";
    import {
        updateUser,
        checkLogin,
        cancelPendingUserUpdates,
    } from "@/components/data/user/update";
    import { alert, confirm, snackbar } from "mdui";
    import { useShared } from "@/components/app/shared";
    import type { UserInfo } from "@core/user/inGame";
    import type { LXNSAuth } from "@/components/integrations/lxns";
    import type { DivingFishAuth } from "@core/integrations/diving-fish/type";
    import { exportUserBackup } from "@/components/data/user/exportBackup";
    import {
        createUserUid,
        deleteScoreHistoryForUser,
        drainAndDiscardScoreHistoryForUser,
        hasStrongIdentityChanged,
        resetUserForNewIdentity,
    } from "@/components/data/user/scoreHistory";
    import { getCollectionImageURL } from "@/components/integrations/assets";

    const shared = useShared();

    const isDialogVisible = ref(false);
    const currentUserToEdit = ref<User | null>(null);
    const editingUserIndex = ref<number | null>(null);

    const router = useRouter();

    const catalogs: Record<ProfileCardKind, readonly { id: number }[]> = {
        [CollectionKind.Icon]: icons,
        [CollectionKind.Plate]: plates,
        [CollectionKind.Title]: titles,
        [CollectionKind.Frame]: frames,
    };

    /**
     * The main user's profile card, shown only when every piece it needs is known. Collections
     * equipped as random are drawn once per app launch.
     */
    const mainProfile = computed(() => {
        // The collection data names the title and tells which collections a draw can show.
        const data =
            titles.length > 0 &&
            getProfileCardData(shared.users[0], {
                random: kind => sessionRandom[kind],
                isKnown: (kind, id) => catalogs[kind].some(collection => collection.id === id),
            });
        const title = data && titles.find(title => title.id === data.titleId);
        return data && title ? { data, title } : null;
    });

    const mainFrameURL = computed(() =>
        mainProfile.value ? getCollectionImageURL("frame", mainProfile.value.data.frameId) : ""
    );

    onMounted(() => {
        // The card names the equipped title from the collection data.
        void getCollectionDataAsync();
    });

    async function removeUserScoreHistory(userUid: string): Promise<boolean> {
        cancelPendingUserUpdates(userUid);
        await drainAndDiscardScoreHistoryForUser(userUid);
        try {
            await deleteScoreHistoryForUser(userUid);
            return true;
        } catch (error) {
            console.error("Failed to delete user score history:", error);
            snackbar({ message: "成绩历史删除失败，请稍后重试", autoCloseDelay: 3000 });
            return false;
        }
    }

    const openEditDialog = (user: User, index: number) => {
        currentUserToEdit.value = toRaw(user);
        editingUserIndex.value = index;
        isDialogVisible.value = true;
    };

    const openAddDialog = () => {
        currentUserToEdit.value = {
            remark: null,
            divingFish: { name: null },
            inGame: { id: null, enabled: false, useFastUpdate: false },
            lxns: { auth: null, name: null, id: null },
            settings: { manuallyUpdate: false },
            data: {
                updateTime: null,
                name: null,
                rating: null,
            },
        };
        editingUserIndex.value = null;
        isDialogVisible.value = true;
    };

    const openDeleteDialog = (index: number) => {
        void confirm({
            headline: `删除绑定的用户：${getUserDisplayName(shared.users[index])}？`,
            description: "用户删除后无法恢复",
            confirmText: "删除",
            cancelText: "取消",
            closeOnEsc: true,
            closeOnOverlayClick: true,
            onOpen: markDialogOpen,
            onClose: markDialogClosed,
            onConfirm: async () => {
                if (index !== null && index >= 0 && index < shared.users.length) {
                    const userUid = shared.users[index].uid;
                    if (userUid) {
                        if (!(await removeUserScoreHistory(userUid))) return;
                    }
                    shared.users.splice(index, 1);
                }
            },
        }).catch(() => undefined);
    };

    const goToUserDetails = (index: number) => {
        // if (index == 0) return router.push("/b50");
        router.push(`/b50/${index}`);
    };
    const goToUserSongs = (index: number) => {
        router.push(`/songs/${index}`);
    };
    const goToRatingHistory = (index: number) => {
        router.push(`/rating-history/${index}`);
    };

    function showUserInfo(user: User) {
        const info = user.data.info as UserInfo;

        void alert({
            headline: `${getUserDisplayName(user)}`,
            description:
                (info
                    ? `头像 ID: ${info.iconId ?? "未知"}\n` +
                      `总觉醒数: ${info.totalAwake ?? "未知"}\n` +
                      `最后游戏程序版本: ${info.lastRomVersion ?? "未知"}\n` +
                      `最后数据版本: ${info.lastDataVersion ?? "未知"}\n` +
                      `Rating 显示设置: ${info.dispRate ?? "未知"}\n` +
                      `对战好友:${
                          info.rivals && info.rivals.length
                              ? "\n    " + info.rivals.join("\n    ")
                              : "无"
                      }\n\n`
                    : "") +
                `最后更新: ${new Date(Number(user.data.updateTime)).toLocaleString() ?? "未知"}`,
            closeOnEsc: true,
            closeOnOverlayClick: true,
            onOpen: dialog => {
                markDialogOpen(dialog);
                // 允许 description 换行显示
                (
                    (dialog.shadowRoot as unknown as HTMLElement).querySelector(
                        "div.panel.has-description > div > slot.description"
                    ) as HTMLElement
                ).style.whiteSpace = "pre-wrap";
            },
            onClose: markDialogClosed,
        }).catch(() => undefined);
    }
    interface UpdatedUserData {
        server: GameServer;
        remark?: string | null;
        divingFish: {
            name: string | null;
            importToken: string | null;
            auth?: DivingFishAuth | null;
        };
        lxns: { auth: LXNSAuth | null; name: string | null; id: number | null };
        inGame: {
            name: string | null;
            id: number | null;
            enabled: boolean;
            useFastUpdate: boolean;
        };
        maishift: { handle: string } | null;
        segaId?: SegaIdCredentials | null;
        settings: { manuallyUpdate: boolean };
    }

    async function saveSegaId(user: User, segaId: UpdatedUserData["segaId"]) {
        if (segaId === undefined || !user.uid) return;
        try {
            await setSegaId(user.uid, segaId);
        } catch (error) {
            console.error("Failed to save the SEGA ID:", error);
            snackbar({ message: "SEGA ID 保存失败，请重试", autoCloseDelay: 3000 });
        }
    }

    const handleUserSave = async (updatedUserData: UpdatedUserData) => {
        if (editingUserIndex.value === null) {
            shared.users.push({
                uid: createUserUid(),
                server: updatedUserData.server,
                remark: updatedUserData.remark,
                divingFish: {
                    name: updatedUserData.divingFish.name,
                    importToken: updatedUserData.divingFish.importToken,
                    // A new user's authorization lives only in the dialog until it is saved.
                    auth: updatedUserData.divingFish.auth ?? null,
                },
                lxns: {
                    auth: null,
                    name: null,
                    id: null,
                },
                inGame: {
                    ...(updatedUserData.inGame.name && { name: updatedUserData.inGame.name }),
                    id: updatedUserData.inGame.id,
                    enabled: updatedUserData.inGame.enabled ?? false,
                    useFastUpdate: updatedUserData.inGame.useFastUpdate ?? false,
                },
                maishift: updatedUserData.maishift,
                settings: {
                    manuallyUpdate: updatedUserData.settings?.manuallyUpdate ?? false,
                },
                data: {
                    updateTime: null,
                    name: null,
                    rating: null,
                },
            });
            void saveSegaId(shared.users.at(-1)!, updatedUserData.segaId);
            currentUserToEdit.value = null;
            isDialogVisible.value = false;
            return;
        }

        const index = editingUserIndex.value;

        if (index >= 0 && index < shared.users.length) {
            const originalUser = shared.users[index];
            const defaultSettings = { manuallyUpdate: false };
            const updatedUser: User = {
                ...originalUser,
                remark: updatedUserData.remark,
                divingFish: {
                    ...originalUser.divingFish,
                    name: updatedUserData.divingFish.name,
                    importToken: updatedUserData.divingFish.importToken,
                },
                lxns: {
                    ...originalUser.lxns,
                    auth: updatedUserData.lxns.auth,
                    name: updatedUserData.lxns.name,
                    id: updatedUserData.lxns.id,
                },
                inGame: {
                    ...originalUser.inGame,
                    id: updatedUserData.inGame.id,
                    enabled: updatedUserData.inGame.enabled ?? originalUser.inGame.enabled ?? false,
                    useFastUpdate:
                        updatedUserData.inGame.useFastUpdate ??
                        originalUser.inGame.useFastUpdate ??
                        false,
                },
                maishift: updatedUserData.maishift,
                settings: {
                    ...defaultSettings,
                    ...(originalUser.settings ?? {}),
                    ...(updatedUserData.settings ?? {}),
                },
            };
            if (hasStrongIdentityChanged(originalUser, updatedUser)) {
                const confirmed = await confirm({
                    headline: "将绑定改为新的用户？",
                    description:
                        "帐号身份发生变化。确认后会清除当前成绩与历史，并作为新的本地用户开始记录。",
                    confirmText: "创建新身份",
                    cancelText: "取消",
                    closeOnEsc: true,
                    closeOnOverlayClick: true,
                    onOpen: markDialogOpen,
                    onClose: markDialogClosed,
                })
                    .then(() => true)
                    .catch(() => false);
                if (!confirmed) return;
                if (originalUser.uid) {
                    if (!(await removeUserScoreHistory(originalUser.uid))) return;
                }
                shared.users[index] = resetUserForNewIdentity(updatedUser);
            } else {
                shared.users[index] = updatedUser;
            }
            void saveSegaId(shared.users[index], updatedUserData.segaId);
        } else {
            console.warn("Invalid user index for update:", index);
        }

        currentUserToEdit.value = null;
        editingUserIndex.value = null;
        isDialogVisible.value = false;
    };

    const setAsDefault = (index: number) => {
        void confirm({
            headline: `将 ${getUserDisplayName(shared.users[index])} 设为主用户？`,
            description: "您只应该将主用户设置为自己",
            confirmText: "确认",
            cancelText: "取消",
            closeOnEsc: true,
            closeOnOverlayClick: true,
            onOpen: markDialogOpen,
            onClose: markDialogClosed,
            onConfirm: () => {
                if (index > 0 && index < shared.users.length) {
                    const user = shared.users.splice(index, 1)[0];
                    shared.users.unshift(user);
                }
                return true;
            },
        }).catch(() => undefined);
    };

    function updateAll() {
        shared.users.forEach(user => {
            const canUpdate =
                getUserServer(user) === "cn" || usesSegaId(user) || usesMaishift(user);
            if (canUpdate && (!user.settings || !user.settings.manuallyUpdate)) {
                updateUser(user);
            }
        });
    }

    const toggleManualUpdate = (index: number) => {
        if (index >= 0 && index < shared.users.length) {
            const user = shared.users[index];
            // Ensure settings object exists
            if (!user.settings) user.settings = { manuallyUpdate: false };
            user.settings.manuallyUpdate = !user.settings.manuallyUpdate;
        }
    };

    function promptUpdateBeforeBackup(user: User, headline: string, description: string) {
        return confirm({
            headline,
            description,
            confirmText: "更新",
            cancelText: "取消",
            closeOnEsc: true,
            closeOnOverlayClick: true,
            onOpen: markDialogOpen,
            onClose: markDialogClosed,
            onConfirm: () => {
                updateUser(user);
            },
        }).catch(() => undefined);
    }

    async function exportUserBackupHandler(user: User) {
        if (!user.inGame.id) return snackbar({ message: "你怎么进来的！", autoCloseDelay: 2000 });
        if (!user.data.updateTime) {
            await promptUpdateBeforeBackup(
                user,
                `用户 ${getUserDisplayName(user)} 尚未更新过数据，无法导出备份`,
                "是否现在更新？(更新后需手动重新导出备份)"
            );
            return;
        }
        if (!user.data.detailed || !Object.keys(user.data.detailed).length) {
            await promptUpdateBeforeBackup(
                user,
                `用户 ${getUserDisplayName(user)} 缺少完整成绩数据，无法导出备份`,
                "是否现在更新？(更新后需手动重新导出备份)"
            );
            return;
        }
        if (!user.data.characters || !user.data.characters.length) {
            let exportScoreOnly = false;
            await confirm({
                headline: `用户 ${getUserDisplayName(user)} 的数据${user.data.characters ? "可能" : ""}不完整`,
                description:
                    "直接导出会缺少收藏品数据，是否执行完整更新？(更新后需手动重新执行导出备份，也可只导出成绩数据)",
                confirmText: "更新",
                cancelText: "仅导出成绩",
                closeOnEsc: true,
                closeOnOverlayClick: true,
                onOpen: markDialogOpen,
                onClose: markDialogClosed,
                onConfirm: () => {
                    updateUser(user);
                },
                onCancel: () => {
                    exportScoreOnly = true;
                },
            }).catch(() => undefined);
            if (!exportScoreOnly) return;
        }
        exportUserBackup(user);
    }
</script>

<template>
    <div class="users-page">
        <section v-if="mainProfile && shared.users[0]" class="profile-hero">
            <div class="profile-backdrop" aria-hidden="true">
                <img class="profile-backdrop-image" :src="mainFrameURL" alt="" draggable="false" />
                <div class="profile-backdrop-fade"></div>
            </div>
            <div class="profile-hero-bar">
                <profile-card
                    class="profile-hero-card"
                    role="button"
                    tabindex="0"
                    :data="mainProfile.data"
                    :title="mainProfile.title"
                    @click="goToUserDetails(0)"
                    @keydown.enter="goToUserDetails(0)"
                    @keydown.space.prevent="goToUserDetails(0)"
                />
                <div class="user-actions profile-hero-actions">
                    <mdui-button-icon
                        variant="standard"
                        icon="update"
                        @click="updateUser(shared.users[0])"
                    ></mdui-button-icon>
                    <mdui-dropdown>
                        <mdui-button-icon slot="trigger" icon="more_vert"></mdui-button-icon>
                        <mdui-menu>
                            <mdui-menu-item @click="openEditDialog(shared.users[0], 0)">
                                修改
                                <mdui-icon slot="icon" name="edit"></mdui-icon>
                            </mdui-menu-item>

                            <mdui-divider />

                            <mdui-menu-item
                                @click="checkLogin(shared.users[0])"
                                v-if="shared.users[0].inGame?.id"
                            >
                                查询登录状态
                                <mdui-icon slot="icon" name="remove_red_eye"></mdui-icon>
                            </mdui-menu-item>

                            <mdui-menu-item @click="showUserInfo(shared.users[0])">
                                查看用户信息
                                <mdui-icon slot="icon" name="info"></mdui-icon>
                            </mdui-menu-item>
                            <mdui-menu-item @click="goToRatingHistory(0)">
                                Rating 历史
                                <mdui-icon slot="icon" name="show_chart"></mdui-icon>
                            </mdui-menu-item>

                            <mdui-menu-item
                                @click="exportUserBackupHandler(shared.users[0])"
                                v-if="shared.users[0].inGame.id"
                            >
                                下载数据备份
                                <mdui-icon slot="icon" name="cloud_download"></mdui-icon>
                            </mdui-menu-item>

                            <mdui-divider />

                            <mdui-menu-item @click="openDeleteDialog(0)">
                                删除
                                <mdui-icon slot="icon" name="delete"></mdui-icon>
                            </mdui-menu-item>
                        </mdui-menu>
                    </mdui-dropdown>
                </div>
            </div>
        </section>
        <div v-if="!mainProfile" style="height: 10px"></div>
        <div class="user-cards-container">
            <template v-for="(user, index) in shared.users" :key="index">
                <mdui-card
                    v-if="index > 0 || !mainProfile"
                    :variant="index ? 'elevated' : 'filled'"
                    clickable
                >
                    <div class="user-name" @click="goToUserDetails(index)">
                        <div class="user-badges">
                            <h2 class="primary-name">
                                {{ getUserDisplayName(user, "未知") }}
                            </h2>
                        </div>
                        <div class="user-badges">
                            <RatingPlate
                                v-if="typeof user.data?.rating === 'number'"
                                class="user-rating"
                                :ra="user.data.rating"
                            ></RatingPlate>
                        </div>
                    </div>
                    <div class="user-actions">
                        <mdui-button-icon
                            variant="standard"
                            icon="update"
                            @click="updateUser(user)"
                        ></mdui-button-icon>
                        <mdui-dropdown>
                            <mdui-button-icon
                                slot="trigger"
                                icon="more_vert"
                                style="margin-right: 10px"
                            ></mdui-button-icon>
                            <mdui-menu>
                                <mdui-menu-item @click="openEditDialog(user, index)">
                                    修改
                                    <mdui-icon slot="icon" name="edit"></mdui-icon>
                                </mdui-menu-item>

                                <mdui-divider />

                                <mdui-menu-item @click="checkLogin(user)" v-if="user.inGame?.id">
                                    查询登录状态
                                    <mdui-icon slot="icon" name="remove_red_eye"></mdui-icon>
                                </mdui-menu-item>

                                <mdui-menu-item
                                    @click="goToUserSongs(index)"
                                    v-if="index && user.data.detailed"
                                >
                                    查看完整成绩
                                    <mdui-icon slot="icon" name="library_music"></mdui-icon>
                                </mdui-menu-item>
                                <mdui-menu-item @click="showUserInfo(user)">
                                    查看用户信息
                                    <mdui-icon slot="icon" name="info"></mdui-icon>
                                </mdui-menu-item>
                                <mdui-menu-item @click="goToRatingHistory(index)">
                                    Rating 历史
                                    <mdui-icon slot="icon" name="show_chart"></mdui-icon>
                                </mdui-menu-item>

                                <!-- <mdui-menu-item @click="previewStockedTickets(user)" v-if="user.inGame?.id">
                            预览倍券
                            <mdui-icon slot="icon" name="airplane_ticket"></mdui-icon>
                        </mdui-menu-item>
                        <mdui-menu-item
                            @click="clearIllegalTicketsPrompt(user)"
                            v-if="user.inGame?.id"
                        >
                            清理补偿倍券
                            <mdui-icon slot="icon" name="airplane_ticket"></mdui-icon>
                        </mdui-menu-item> -->

                                <mdui-menu-item
                                    @click="exportUserBackupHandler(user)"
                                    v-if="user.inGame.id"
                                >
                                    下载数据备份
                                    <mdui-icon slot="icon" name="cloud_download"></mdui-icon>
                                </mdui-menu-item>

                                <mdui-divider />

                                <mdui-menu-item @click="toggleManualUpdate(index)" v-if="index">
                                    手动更新模式
                                    <mdui-icon
                                        slot="icon"
                                        :name="user.settings?.manuallyUpdate ? 'check' : ''"
                                    ></mdui-icon>
                                </mdui-menu-item>

                                <mdui-menu-item @click="setAsDefault(index)" v-if="index">
                                    设为主用户
                                    <mdui-icon slot="icon" name="vertical_align_top"></mdui-icon>
                                </mdui-menu-item>
                                <mdui-menu-item @click="openDeleteDialog(index)">
                                    删除
                                    <mdui-icon slot="icon" name="delete"></mdui-icon>
                                </mdui-menu-item>
                            </mdui-menu>
                        </mdui-dropdown>
                        <!-- <mdui-button end-icon="arrow_forward" @click="goToUserDetails(index)">详情</mdui-button> -->
                    </div>
                </mdui-card>
            </template>
        </div>
    </div>

    <BindUserDialog
        v-model="isDialogVisible"
        :user="currentUserToEdit"
        :user-index="editingUserIndex ?? shared.users.length"
        :is-editing-new-user="editingUserIndex === null"
        :is-first-user="editingUserIndex === null && shared.users.length === 0"
        @save="handleUserSave"
        @created="index => openEditDialog(shared.users[index], index)"
    />

    <div class="fab-container">
        <mdui-fab icon="update" extended v-if="shared.users.length" @click="updateAll">
            全部更新
        </mdui-fab>
        <mdui-fab icon="add" :extended="!shared.users.length" @click="openAddDialog">
            添加用户
        </mdui-fab>
    </div>
</template>

<style scoped>
    .users-page {
        margin: 0 -16px;
        padding: 0 16px;
        overflow-x: clip;
    }

    .profile-hero {
        position: relative;
        margin: 0 -16px -50px;
        min-height: 210px;
    }

    .profile-backdrop {
        position: absolute;
        inset: 0;
        z-index: 0;
        overflow: hidden;
        pointer-events: none;
    }

    .profile-backdrop-image {
        display: block;
        width: 100%;
        height: 100%;
        object-fit: cover;
        object-position: center;
        user-select: none;
    }

    .profile-backdrop-fade {
        position: absolute;
        inset: 0;
        background: linear-gradient(
            180deg,
            rgba(var(--mdui-color-surface), 0.05) 0%,
            rgba(var(--mdui-color-surface), 0.12) 45%,
            rgba(var(--mdui-color-surface), 0.65) 78%,
            rgb(var(--mdui-color-surface)) 100%
        );
    }

    /* Above the user cards, so the menu opened from here covers them. */
    .profile-hero-bar {
        position: relative;
        z-index: 2;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        width: calc((100% - 32px) * 0.975);
        margin: 0 auto;
        padding: 16px 0 16px;
    }

    .profile-hero-card {
        flex: 0 1 540px;
        min-width: 0;
        height: 87px;
        border-radius: 12px;
        box-shadow: 0 4px 16px rgba(0, 0, 0, 0.24);
        cursor: pointer;
    }

    .profile-hero-card:focus-visible {
        outline: 2px solid rgb(var(--mdui-color-primary));
        outline-offset: 2px;
    }

    .profile-hero-actions {
        position: relative;
        isolation: isolate;
        flex-shrink: 0;
        gap: 2.5px;
        margin-right: 10px;
        border-radius: 999px;
        box-shadow: 0 2px 8px rgba(0, 0, 0, 0.16);
    }

    /*
     * The blur sits on a pseudo-element: on the container it would become the containing block of
     * the dropdown's fixed panel and push the menu off screen.
     */
    .profile-hero-actions::before {
        content: "";
        position: absolute;
        inset: 0;
        z-index: -1;
        border-radius: inherit;
        background: rgba(var(--mdui-color-surface-container-high), 0.78);
        backdrop-filter: blur(8px);
        -webkit-backdrop-filter: blur(8px);
    }

    .profile-hero-actions mdui-button-icon {
        margin-right: 0 !important;
    }

    .user-cards-container {
        position: relative;
        z-index: 1;
        display: flex;
        flex-direction: column;
        gap: 10px;
        padding-bottom: calc(3.5rem + 32px);
    }

    mdui-card {
        width: 97.5%;
        margin-left: 1.25%;
        align-items: center;

        display: flex;
        justify-content: space-between;
    }

    .user-name {
        max-width: calc(97.5vw - 37.5px - 5rem);
        box-sizing: border-box;
        min-width: 0;
        display: flex;
        flex-direction: column;
        height: 100%;
        justify-content: space-evenly;
        align-items: flex-start;
        padding: 10px 10px 13px 15px;
        width: 100%;
    }
    .user-badges {
        display: flex;
        flex-direction: row;
        align-items: center;
        justify-content: flex-start;
        gap: 5px;
        height: 2rem;
    }
    .primary-name {
        font-weight: 500;
        margin-top: 0;
        margin-bottom: 5px;
    }
    .user-rating {
        margin-left: 0;
    }

    @media (max-width: 519px) {
        .profile-hero-card {
            flex: 1 1 auto;
            width: 100%;
        }

        .profile-hero-actions {
            position: absolute;
            top: 22px;
            right: 10px;
            margin-right: 0;
        }
    }

    @media (min-width: 680px) {
        .profile-hero-bar {
            gap: 16px;
        }
    }

    @media (min-aspect-ratio: 1.001/1) {
        .users-page {
            margin: 0 -16px 0 0;
            padding: 0 16px 0 0;
        }

        .profile-hero {
            margin: 0 -16px -50px 0;
        }

        .profile-hero-bar {
            width: calc((100% - 16px) * 0.975);
            margin-right: 0;
            margin-left: calc((100% - 16px) * 0.0125);
        }
    }

    /* svg {
        padding-left: 15px;
    } */

    .user-actions {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 2.5px;

        /* padding-right: 10px; */
    }

    .fab-container {
        position: fixed;
        z-index: 2;
        right: calc(16px + var(--safe-right));
        display: flex;
        flex-direction: row-reverse;
        gap: 15px;
        bottom: calc(var(--nav-bar-height) + 16px);

        @media (min-aspect-ratio: 1.001/1) {
            bottom: calc(var(--safe-bottom) + 16px);
        }
    }
</style>

<template>
    <mdui-dialog
        ref="dialogRef"
        close-on-esc
        close-on-overlay-click
        :open="open"
        :fullscreen="shared.isSmallScreen"
        @open.self="markDialogOpen"
        @close.self="scrollDialogToTopAndMarkClosed"
    >
        <mdui-top-app-bar slot="header">
            <mdui-button-icon
                :icon="shared.isSmallScreen ? 'arrow_back' : 'close'"
                @click="dialogRef.open = false"
            ></mdui-button-icon>
            <mdui-button
                v-if="shared.isSmallScreen"
                variant="text"
                class="icon-btn"
                @click="dialogRef.open = false"
                style="aspect-ratio: 1"
            >
                <img src="/favicon.ico" alt="icon" class="favicon-icon favicon" />
            </mdui-button>
            <mdui-top-app-bar-title
                @click="copyTextToClipboard(chart?.music?.info.title || '')"
                style="cursor: pointer"
            >
                {{ chart?.music?.info.title || "" }}
            </mdui-top-app-bar-title>
        </mdui-top-app-bar>

        <div class="song-header" v-if="chart?.music">
            <div class="song-cover-container">
                <img
                    class="song-cover"
                    :src="chart?.music ? getCoverURL(chart.music.id) : ''"
                    crossorigin="anonymous"
                />
                <div class="type-pill" :type="chart.music.info.type">
                    <span>{{ chart.music.info.type }}</span>
                </div>
            </div>
            <div class="song-info">
                <div
                    class="song-info-item clickable"
                    @click="copyTextToClipboard(chart?.music?.info.id?.toString() || '?')"
                >
                    <mdui-icon name="numbers" class="info-icon"></mdui-icon>
                    <span class="info-text">{{ chart?.music?.info.id || "?" }}</span>
                </div>
                <div class="song-info-item">
                    <mdui-icon name="category" class="info-icon"></mdui-icon>
                    <span class="info-text">{{ chart?.music?.info.genre || "未知" }}</span>
                </div>
                <div class="song-info-item">
                    <mdui-icon name="speed" class="info-icon"></mdui-icon>
                    <span class="info-text">{{ chart?.music?.info.bpm || "未知" }} BPM</span>
                </div>
                <div class="song-info-item">
                    <mdui-icon name="calendar_month" class="info-icon"></mdui-icon>
                    <span class="info-text">{{ chart?.music?.info.from || "未知" }}</span>
                </div>
                <div
                    class="song-info-item clickable"
                    @click="copyTextToClipboard(chart?.music?.info.artist || '未知')"
                >
                    <mdui-icon name="person" class="info-icon"></mdui-icon>
                    <span class="info-text font-bold artist-text">
                        {{ chart?.music?.info.artist || "未知" }}
                    </span>
                </div>
            </div>
        </div>

        <mdui-tabs
            :value="expandedChartId !== null ? expandedChartId.toString() : ''"
            placement="top"
            full-width
            v-if="chart"
        >
            <mdui-tab
                v-for="chartInfo of singleLevel ? [chart] : chart.music?.charts"
                :key="chartInfo.id"
                :value="chartInfo.id.toString()"
                @click="expandedChartId = chartInfo.id"
            >
                <span class="difficulty-constant">{{ chartInfo.info.constant.toFixed(1) }}</span>
                <div class="tab-header" slot="icon">
                    <span class="difficulty-badge" :class="`difficulty-${chartInfo.info.grade}`">
                        {{ getChartDifficultyBadgeLabel(chartInfo.info.grade) }}
                    </span>
                </div>
            </mdui-tab>
        </mdui-tabs>

        <div v-if="currentChart" style="padding-top: 0.5rem">
            <!-- 当前用户成绩信息 -->
            <div class="score-summary" v-if="currentChartScore && currentChartScore.rankRate">
                <!-- 第一行：rank图标和achievement百分比 -->
                <div class="score-row-main">
                    <div class="rank-section">
                        <img
                            v-if="currentChartScore.rankRate"
                            :src="`/icons/${currentChartScore.rankRate.replace('p', 'plus')}.png`"
                            class="rank-icon-large"
                        />
                    </div>
                    <div class="achievement-section">
                        <div class="achievement-percentage">
                            {{ currentChartScore.achievements?.toFixed(4) }}%
                        </div>
                    </div>
                </div>

                <!-- 第二行：fc/fs图标和rating -->
                <div class="score-row-secondary">
                    <div class="score-badges">
                        <span class="badge-slot">
                            <img
                                v-if="currentChartScore.comboStatus"
                                :src="`/icons/music_icon_${currentChartScore.comboStatus}.png`"
                                class="badge-icon"
                            />
                            <span v-else class="badge-placeholder"></span>
                        </span>
                        <span class="badge-slot">
                            <img
                                v-if="currentChartScore.syncStatus"
                                :src="`/icons/music_icon_${currentChartScore.syncStatus.replace('sd', 'dx')}.png`"
                                class="badge-icon"
                            />
                            <span v-else class="badge-placeholder"></span>
                        </span>
                    </div>
                    <div class="rating-display" v-if="currentChartScore.deluxeRating">
                        <div class="rating-score-display">
                            <div class="dx-score-value" v-if="displayedPlayCount">
                                {{ displayedPlayCount }}
                            </div>
                            <div class="dx-score-value">
                                {{ currentChartScore.deluxeRating }}
                            </div>
                            <div class="dx-score-value">
                                {{ currentChartScore.deluxeScore }} /
                                {{ currentChart.info.deluxeScoreMax }}
                            </div>
                        </div>
                        <div class="dx-score-stars">
                            <img
                                v-if="dxScoreStarsCount > 0"
                                :src="dxScoreStarsImg"
                                class="dx-stars-img"
                                v-for="i in dxScoreStarsCount"
                                :key="i"
                            />
                        </div>
                    </div>
                </div>
            </div>

            <div class="chart-search-urls" v-if="currentChart">
                <mdui-button variant="tonal" icon="calculate" @click="showScoreCalculator = true">
                    容错
                </mdui-button>
                <mdui-dropdown @open.stop @close.stop>
                    <mdui-button slot="trigger" variant="tonal" icon="video_library">
                        搜索
                    </mdui-button>
                    <mdui-menu>
                        <mdui-menu-item
                            v-for="site in getChartSearchUrls(currentChart)"
                            :key="site.name"
                            :href="site.url"
                            target="_blank"
                            :icon="site.icon"
                        >
                            {{ site.name }}
                        </mdui-menu-item>
                        <mdui-divider></mdui-divider>
                        <mdui-menu-item
                            key="simaihub"
                            :href="`https://simaihub.dev/music/${currentChart.music.id}`"
                            target="_blank"
                            icon="download"
                        >
                            下载谱面
                        </mdui-menu-item>
                    </mdui-menu>
                </mdui-dropdown>
                <mdui-dropdown stay-open-on-click @open.stop @close.stop>
                    <mdui-button
                        slot="trigger"
                        variant="tonal"
                        :icon="isSavedInAnyFavoriteList ? 'bookmark' : 'bookmark_border'"
                    >
                        收藏
                    </mdui-button>
                    <mdui-menu>
                        <mdui-menu-item
                            v-for="fav in shared.favorites"
                            :key="fav.name"
                            :value="fav.name"
                            @click="toggleFavorite(fav, currentChart)"
                            :style="{
                                backgroundColor: isFavoriteChart(fav, currentChart)
                                    ? 'rgba(var(--mdui-color-primary),12%)'
                                    : '',
                            }"
                            :icon="isFavoriteChart(fav, currentChart) ? 'check' : ''"
                        >
                            {{ fav.name }}
                        </mdui-menu-item>
                        <mdui-menu-item icon="add" @click="newFavList">新增</mdui-menu-item>
                    </mdui-menu>
                </mdui-dropdown>
            </div>

            <!-- 谱面基本信息 -->
            <mdui-card class="chart-basic-info" variant="filled" clickable>
                <mdui-collapse>
                    <mdui-collapse-item
                        trigger=".chart-basic-info"
                        @open="chartBasicInfoExpanded = true"
                        @close="chartBasicInfoExpanded = false"
                    >
                        <div slot="header" class="chart-basic-info-header">
                            <span class="info-label">{{ currentChart.info.charter }}</span>
                            <span v-if="!chartBasicInfoExpanded && currentChart.info.stat">
                                {{ currentChart.info.stat.fit_diff.toFixed(1) }}
                            </span>
                            <mdui-icon
                                :name="`keyboard_arrow_${chartBasicInfoExpanded ? 'up' : 'down'}`"
                            ></mdui-icon>
                            <!-- <span v-if="getCurrentChartPosition(currentChart) !== '-'">{{ getCurrentChartPosition(currentChart) }}</span> -->
                        </div>
                        <div style="height: 1rem"></div>
                        <div>
                            <!-- <div class="info-row">
                                <span class="info-label">谱师</span>
                                <span
                                    class="info-value"
                                    @click="copyTextToClipboard(currentChart.info.charter)"
                                    style="cursor: pointer"
                                >
                                    {{ currentChart.info.charter }}
                                </span>
                            </div> -->
                            <div class="info-row">
                                <span class="info-label">拟合定数</span>
                                <span
                                    class="info-value"
                                    @click="
                                        currentChart.info.stat &&
                                        showChartStats(currentChart.info.stat)
                                    "
                                    style="cursor: pointer"
                                >
                                    {{
                                        currentChart.info.stat
                                            ? currentChart.info.stat.fit_diff.toFixed(4)
                                            : "蛤 怎么没数据"
                                    }}
                                </span>
                            </div>
                            <!-- <div class="info-row" v-if="currentChart.score?.playCount">
                                <span class="info-label">游玩次数</span>
                                <span class="info-value">{{ currentChart.score.playCount }}</span>
                            </div> -->
                            <div
                                class="info-row"
                                v-if="getCurrentChartPosition(currentChart) !== '-'"
                            >
                                <span class="info-label">项目位置</span>
                                <span class="info-value">
                                    {{ getCurrentChartPosition(currentChart) }}
                                </span>
                            </div>
                            <div class="info-row" v-if="currentChartScore?.lastChangedAt">
                                <span class="info-label">成绩最后变动</span>
                                <span class="info-value">
                                    {{ formatScoreChangedAt(currentChartScore.lastChangedAt) }}
                                </span>
                            </div>
                            <div class="info-row">
                                <span class="info-label">Note 统计</span>
                                <div class="info-value notes-breakdown">
                                    <table class="notes-custom-table" aria-label="Note 统计">
                                        <tbody>
                                            <tr>
                                                <td class="note-type">TAP</td>
                                                <td class="note-separator">:</td>
                                                <td class="note-count">{{ noteCounts.tap }}</td>
                                            </tr>
                                            <tr>
                                                <td class="note-type">HOLD</td>
                                                <td class="note-separator">:</td>
                                                <td class="note-count">{{ noteCounts.hold }}</td>
                                            </tr>
                                            <tr>
                                                <td class="note-type">SLIDE</td>
                                                <td class="note-separator">:</td>
                                                <td class="note-count">{{ noteCounts.slide }}</td>
                                            </tr>
                                            <tr v-if="noteCounts.hasTouch">
                                                <td class="note-type">TOUCH</td>
                                                <td class="note-separator">:</td>
                                                <td class="note-count">{{ noteCounts.touch }}</td>
                                            </tr>
                                            <tr>
                                                <td class="note-type">BREAK</td>
                                                <td class="note-separator">:</td>
                                                <td class="note-count">{{ noteCounts.break }}</td>
                                            </tr>
                                            <tr class="note-total">
                                                <td class="note-type">总计</td>
                                                <td class="note-separator">:</td>
                                                <td class="note-count">{{ noteCounts.total }}</td>
                                            </tr>
                                        </tbody>
                                    </table>
                                </div>
                            </div>
                        </div>
                    </mdui-collapse-item>
                </mdui-collapse>
            </mdui-card>

            <!-- Rating 阶段 -->
            <div
                style="
                    display: flex;
                    justify-content: space-between;
                    align-items: center;
                    margin-bottom: 0;
                "
            >
                <h3 style="margin: 0">Rating 阶段</h3>
                <mdui-dropdown @open.stop @close.stop>
                    <mdui-chip slot="trigger" end-icon="keyboard_arrow_down">
                        {{ ratingDisplayMode === "完整" ? "全部" : ratingDisplayMode }}
                    </mdui-chip>
                    <mdui-menu>
                        <mdui-menu-item
                            v-for="mode in availableRatingDisplayModes"
                            :key="mode"
                            :value="mode"
                            @click="ratingDisplayMode = mode"
                            :style="{
                                backgroundColor:
                                    ratingDisplayMode === mode
                                        ? 'rgba(var(--mdui-color-primary),12%)'
                                        : '',
                            }"
                            :icon="ratingDisplayMode === mode ? 'check' : ''"
                        >
                            {{ mode === "完整" ? "全部" : mode }}
                        </mdui-menu-item>
                    </mdui-menu>
                </mdui-dropdown>
            </div>
            <mdui-list>
                <mdui-list-item
                    v-for="i of getDisplayedChartRaTable()"
                    :key="i.achievements"
                    nonclickable
                >
                    <div class="list-container">
                        <div class="list-title">
                            {{ RANK_RATE_DISPLAY_NAMES[i.rank] }}
                            <span class="description">{{ i.achievements.toFixed(4) }}%</span>
                        </div>
                        <span
                            v-if="
                                currentUserLowestRaInChartOrSection &&
                                i.rating > (currentUserLowestRaInChartOrSection || 0)
                            "
                        >
                            +{{ i.rating - (currentUserLowestRaInChartOrSection || 0) }}
                        </span>
                        {{ i.rating }}
                    </div>
                </mdui-list-item>
            </mdui-list>

            <div v-if="chartFriendsScores.length > 1" class="friends-section">
                <h3>好友排名</h3>
                <mdui-list>
                    <mdui-list-item
                        v-for="(f, idx) in chartFriendsScores"
                        :key="f.name"
                        nonclickable
                        :active="f.user === currentUser"
                        rounded
                    >
                        <div class="friend-score-row">
                            <span class="friend-rank">
                                {{ getRanks(chartFriendsScores)[idx] }}
                            </span>
                            <span class="friend-name">
                                {{ getUserDisplayName(f.user) }}
                            </span>
                            <span class="friend-achievement">
                                {{
                                    typeof f.achievements === "number"
                                        ? `${f.achievements.toFixed(4)}%`
                                        : f.played
                                          ? "0.0000%"
                                          : "-"
                                }}
                            </span>
                            <span class="friend-fc">
                                <img
                                    v-if="f.fc"
                                    :src="`/icons/music_icon_${f.fc}.png`"
                                    class="icon"
                                />
                                <span v-else class="icon-placeholder"></span>
                            </span>
                            <span class="friend-fs">
                                <img
                                    v-if="f.fs"
                                    :src="`/icons/music_icon_${f.fs.replace('sd', 'dx')}.png`"
                                    class="icon"
                                />
                                <span v-else class="icon-placeholder"></span>
                            </span>
                        </div>
                    </mdui-list-item>
                </mdui-list>
            </div>

            <section
                v-if="currentUser?.uid && currentChartScore?.lastChangedAt"
                class="score-history-section"
            >
                <mdui-collapse>
                    <mdui-collapse-item
                        ref="scoreHistoryCollapseItemRef"
                        trigger=".score-history-toggle"
                        @open="openScoreHistory"
                        @close="scoreHistoryExpanded = false"
                    >
                        <div slot="header" class="score-history-header">
                            <h3>成绩历史</h3>
                            <div class="score-history-summary">
                                <mdui-dropdown v-if="scoreHistoryExpanded" @open.stop @close.stop>
                                    <mdui-chip slot="trigger" end-icon="keyboard_arrow_down">
                                        {{
                                            includePlayCountOnlyHistory
                                                ? "包含仅游玩次数"
                                                : "仅成绩变动"
                                        }}
                                    </mdui-chip>
                                    <mdui-menu>
                                        <mdui-menu-item
                                            :value="false"
                                            @click="setScoreHistoryFilter(false)"
                                            :style="{
                                                backgroundColor: !includePlayCountOnlyHistory
                                                    ? 'rgba(var(--mdui-color-primary),12%)'
                                                    : '',
                                            }"
                                            :icon="!includePlayCountOnlyHistory ? 'check' : ''"
                                        >
                                            仅成绩变动
                                        </mdui-menu-item>
                                        <mdui-menu-item
                                            :value="true"
                                            @click="setScoreHistoryFilter(true)"
                                            :style="{
                                                backgroundColor: includePlayCountOnlyHistory
                                                    ? 'rgba(var(--mdui-color-primary),12%)'
                                                    : '',
                                            }"
                                            :icon="includePlayCountOnlyHistory ? 'check' : ''"
                                        >
                                            包含仅游玩次数
                                        </mdui-menu-item>
                                    </mdui-menu>
                                </mdui-dropdown>
                                <mdui-button-icon
                                    class="score-history-toggle"
                                    :icon="`keyboard_arrow_${scoreHistoryExpanded ? 'up' : 'down'}`"
                                    :aria-label="
                                        scoreHistoryExpanded ? '折叠成绩历史' : '展开成绩历史'
                                    "
                                ></mdui-button-icon>
                            </div>
                        </div>
                        <div class="score-history-content">
                            <div v-if="scoreHistoryLoading" class="score-history-state">
                                <mdui-circular-progress></mdui-circular-progress>
                                <span>正在加载成绩历史…</span>
                            </div>
                            <div v-else-if="scoreHistoryError" class="score-history-state">
                                <span>{{ scoreHistoryError }}</span>
                                <mdui-button variant="text" @click.stop="reloadScoreHistory">
                                    重试
                                </mdui-button>
                            </div>
                            <div v-else-if="scoreHistoryEntries.length" class="score-history-list">
                                <article
                                    v-for="entry in scoreHistoryEntries"
                                    :key="entry.event.id"
                                    class="score-history-event"
                                >
                                    <div class="score-history-event-header">
                                        <strong>
                                            {{
                                                entry.event.kind === "initial"
                                                    ? "最早已知成绩"
                                                    : formatScoreHistorySource(entry.event.source)
                                            }}
                                        </strong>
                                        <time>
                                            {{ formatScoreChangedAt(entry.event.observedAt) }}
                                        </time>
                                    </div>
                                    <div
                                        v-for="change in getScoreHistoryDisplayChanges(entry)"
                                        :key="change.label"
                                        class="score-history-change"
                                    >
                                        <span>{{ change.label }}</span>
                                        <span>
                                            <template v-if="change.before !== null">
                                                {{ change.before }} →
                                            </template>
                                            {{ change.after }}
                                        </span>
                                    </div>
                                </article>
                                <mdui-button
                                    v-if="scoreHistoryNextOffset !== null"
                                    variant="text"
                                    @click.stop="loadMoreScoreHistory"
                                >
                                    加载更多
                                </mdui-button>
                            </div>
                            <article
                                v-else-if="currentChartScore.lastChangedAt"
                                class="score-history-event"
                            >
                                <div class="score-history-event-header">
                                    <strong>最早已知成绩</strong>
                                    <time>
                                        {{ formatScoreChangedAt(currentChartScore.lastChangedAt) }}
                                    </time>
                                </div>
                                <div
                                    v-for="change in getCurrentScoreHistoryDisplayChanges()"
                                    :key="change.label"
                                    class="score-history-change"
                                >
                                    <span>{{ change.label }}</span>
                                    <span>{{ change.after }}</span>
                                </div>
                            </article>
                            <div v-else class="score-history-state">将在下次成功更新后开始记录</div>
                        </div>
                    </mdui-collapse-item>
                </mdui-collapse>
            </section>
        </div>

        <h3 v-if="chart?.music && chart?.music.info.aliases && chart.music.info.aliases.length">
            别名
        </h3>
        <div
            class="chip-container"
            v-if="chart?.music && chart?.music.info.aliases && chart.music.info.aliases.length"
        >
            <mdui-chip
                v-for="alias in chart.music.info.aliases"
                :key="alias"
                @click="copyTextToClipboard(alias)"
                style="cursor: pointer"
            >
                {{ alias }}
            </mdui-chip>
        </div>

        <section v-if="chart?.music" class="related-collections-section">
            <mdui-collapse>
                <mdui-collapse-item
                    ref="relatedCollectionsCollapseItemRef"
                    trigger=".related-collections-toggle"
                    @open="relatedCollectionsExpanded = true"
                    @close="relatedCollectionsExpanded = false"
                >
                    <div slot="header" class="related-collections-header">
                        <h3>关联收藏品</h3>
                        <div class="related-collections-summary">
                            <span v-if="isCollectionDataLoading">加载中</span>
                            <span v-else>{{ relatedCollections.length }} 项</span>
                            <mdui-button-icon
                                class="related-collections-toggle"
                                :icon="`keyboard_arrow_${relatedCollectionsExpanded ? 'up' : 'down'}`"
                                :aria-label="
                                    relatedCollectionsExpanded ? '折叠关联收藏品' : '展开关联收藏品'
                                "
                            ></mdui-button-icon>
                        </div>
                    </div>

                    <div class="related-collections-content">
                        <div v-if="isCollectionDataLoading" class="related-collections-state">
                            <mdui-circular-progress></mdui-circular-progress>
                            <span>正在加载收藏品…</span>
                        </div>
                        <div
                            v-else-if="collectionDataError && !hasRelatedCollectionCandidates"
                            class="related-collections-state"
                        >
                            <span>{{ collectionDataError }}</span>
                            <mdui-button variant="text" @click.stop="refreshCollectionData">
                                重试
                            </mdui-button>
                        </div>
                        <div v-else-if="relatedCollections.length" class="related-collections-grid">
                            <mdui-card
                                v-for="collection in relatedCollections"
                                :key="`${collection.type}-${collection.id}`"
                                variant="outlined"
                                :clickable="relatedCollectionDetails"
                                class="related-collection-card"
                                @click.stop="openRelatedCollection(collection)"
                            >
                                <div class="related-collection-preview">
                                    <CollectionTitle
                                        v-if="collection.type === CollectionKind.Title"
                                        :title="collection as Title"
                                    />
                                    <img
                                        v-else
                                        :src="getRelatedCollectionImageUrl(collection)"
                                        :alt="collection.name"
                                        class="related-collection-image"
                                        :class="{
                                            square: collection.type === CollectionKind.Icon,
                                            plate: collection.type === CollectionKind.Plate,
                                            frame: collection.type === CollectionKind.Frame,
                                        }"
                                        crossorigin="anonymous"
                                    />
                                </div>
                                <div
                                    v-if="collection.type !== CollectionKind.Title"
                                    class="related-collection-name"
                                >
                                    {{ collection.name }}
                                </div>
                                <div class="related-collection-meta">
                                    <span>{{ getCollectionKindName(collection.type) }}</span>
                                    <span>#{{ collection.id }}</span>
                                </div>
                            </mdui-card>
                        </div>
                        <div v-else class="related-collections-empty">暂无关联收藏品</div>
                    </div>
                </mdui-collapse-item>
            </mdui-collapse>
        </section>
    </mdui-dialog>

    <ScoreCalculatorDialog
        :open="showScoreCalculator"
        :chart="currentChart"
        @update:open="showScoreCalculator = $event"
        :copyTextToClipboard="copyTextToClipboard"
    />
    <CollectionInfoDialog
        v-if="relatedCollectionDetails"
        :open="relatedCollectionDialog.open"
        :collection="relatedCollectionDialog.collection"
        @update:open="handleRelatedCollectionDialogOpen"
    />
</template>

<script setup lang="ts">
    import type { Chart } from "@/components/data/music/type";
    import { getDetailedRatingsByConstant } from "@/components/data/chart/rating";
    import { RANK_RATE_DISPLAY_NAMES } from "@/components/data/maiTypes";
    import { computed, nextTick, ref, watch } from "vue";
    import { markDialogOpen, markDialogClosed } from "@/components/app/router";
    import { useShared } from "@/components/app/shared";
    import { prompt, dialog } from "mdui";
    import { copyTextToClipboard } from "@/components/app/utils";
    import { getChartPositionFromCache } from "@/components/data/chart/chartPosition";
    import type { FavoriteList, FavoriteChart } from "@/components/data/user/type";
    import { createFavoriteUid } from "@/components/data/user/favoriteIdentity";
    import type { ChartStats } from "@/components/integrations/diving-fish/type";
    import { chartScoreFromDF } from "@/components/integrations/diving-fish";
    import { type User, getUserDisplayName } from "@/components/data/user/type";
    import { getCollectionImageURL, getCoverURL } from "@/components/integrations/assets";
    import CollectionInfoDialog from "@/components/data/collection/CollectionInfo.vue";
    import CollectionTitle from "@/components/data/collection/CollectionTitle.vue";
    import { getChartDifficultyBadgeLabel } from "./difficulty";
    import { getChartSearchUrls } from "./getSearchUrls";
    import ScoreCalculatorDialog from "./ScoreCalculatorDialog.vue";
    import { findDetailedScoreForChart } from "./scoreLookup";
    import { getDeluxeScoreStarsImg, getDeluxeScoreTier } from "@/utils";
    import {
        collectionDataError,
        frames,
        icons,
        isCollectionDataLoading,
        plates,
        refreshCollectionData,
        titles,
    } from "@/components/data/collection";
    import { CollectionKind, type Collection, type Title } from "@/components/data/collection/type";
    import { getRelatedCollectionsForChart } from "@/components/data/collection/relatedCollections";
    import {
        formatPlayCount,
        getChartPlayCountEstimate,
        getScoreHistoryChartKey,
        getScoreHistoryDisplayChanges,
        getScoreHistoryPage,
        formatScoreHistorySource,
        type PlayCountEstimate,
        type ScoreHistoryTimelineEntry,
    } from "@/components/data/user/scoreHistory";

    const shared = useShared();

    const props = withDefaults(
        defineProps<{
            open: boolean;
            chart: Chart | null;
            singleLevel?: boolean;
            targetUserId?: string;
            relatedCollectionDetails?: boolean;
        }>(),
        { relatedCollectionDetails: true }
    );
    const emit = defineEmits<{ (event: "update:open", value: boolean): void }>();
    const dialogRef = ref<any>(null);
    const friendsScores = ref<
        {
            name: string;
            achievements?: number;
            ra?: number;
            rate?: string;
            fc?: string;
            fs?: string;
            played: boolean;
        }[]
    >([]);
    const currentUser = ref<User | null>(null);
    type RatingDisplayMode = "简洁" | "吃分" | "完整";
    const ratingModeOrder: RatingDisplayMode[] = ["简洁", "吃分", "完整"];
    const ratingDisplayMode = ref<RatingDisplayMode>(
        shared.appSettings.defaultChartRatingDisplayMode
    );
    const expandedChartId = ref<number | null>(null);
    const showScoreCalculator = ref(false);
    const chartBasicInfoExpanded = ref(false);
    const scoreHistoryExpanded = ref(false);
    const scoreHistoryCollapseItemRef = ref<any>(null);
    const scoreHistoryEntries = ref<ScoreHistoryTimelineEntry[]>([]);
    const scoreHistoryNextOffset = ref<number | null>(null);
    const scoreHistoryLoading = ref(false);
    const scoreHistoryError = ref<string | null>(null);
    const includePlayCountOnlyHistory = ref(false);
    const currentPlayCountEstimate = ref<PlayCountEstimate | null>(null);
    let scoreHistoryRequestToken = 0;
    const relatedCollectionsExpanded = ref(false);
    const relatedCollectionsCollapseItemRef = ref<any>(null);
    const relatedCollectionDialog = ref<{ open: boolean; collection: Collection | null }>({
        open: false,
        collection: null,
    });

    // 存储每个难度对应的好友成绩
    const chartFriendsScoresMap = ref<Map<number, any[]>>(new Map());
    // 存储每个难度对应的项目位置（从缓存中获取）
    const chartPositionMap = ref<Map<number, string>>(new Map());

    // 对话框打开动画完成后，滚动内容到顶部
    function scrollDialogToTopAndMarkClosed(event: Event) {
        resetScoreHistoryView();
        markDialogClosed(event);
        emit("update:open", false);
        if (dialogRef.value) {
            // 尝试访问 shadow DOM 中的 body 或 panel 部分
            const shadowRoot = dialogRef.value.shadowRoot;
            if (shadowRoot) {
                // 尝试 body 部分（通常是可滚动区域）
                const body = shadowRoot.querySelector(".body");
                if (body) {
                    body.scrollTop = 0;
                }
                // 尝试 panel 部分
                const panel = shadowRoot.querySelector(".panel");
                if (panel) {
                    panel.scrollTop = 0;
                }
            }
            // 也尝试滚动 dialog 元素本身（如果它可滚动）
            dialogRef.value.scrollTop = 0;
        }
    }

    watch(
        () => props.open,
        async newValue => {
            if (newValue) {
                relatedCollectionsExpanded.value = false;
                scoreHistoryExpanded.value = false;
            }
            await nextTick();
            if (newValue && relatedCollectionsCollapseItemRef.value) {
                relatedCollectionsCollapseItemRef.value.open = false;
            }
            if (newValue && scoreHistoryCollapseItemRef.value) {
                scoreHistoryCollapseItemRef.value.open = false;
            }
            if (dialogRef.value) {
                dialogRef.value.open = newValue;
            }
            if (!newValue) return;

            friendsScores.value = [];
            currentUser.value = null;
            chartFriendsScoresMap.value.clear();

            if (!props.chart?.music?.charts) return;

            expandedChartId.value = props.chart.id;

            if (shared.users.length > 0) {
                // If targetUserId is provided, use that user, otherwise use the first user (current user)
                if (props.targetUserId) {
                    const targetUserIndex = parseInt(props.targetUserId);
                    const targetUser = shared.users[targetUserIndex];
                    if (targetUser) {
                        currentUser.value = targetUser;
                    } else {
                        currentUser.value = shared.users[0] || null;
                    }
                } else {
                    currentUser.value = shared.users[0] || null;
                }
            }

            // 从缓存中加载项目位置
            await loadChartPositionsFromCache();
            ratingDisplayMode.value = resolveAvailableRatingDisplayMode(
                shared.appSettings.defaultChartRatingDisplayMode
            );

            // 为每个难度生成好友成绩数据
            props.chart.music.charts.forEach(chartInfo => {
                interface ChartFriend {
                    name: string;
                    user: User;
                    achievements?: number;
                    ra?: number;
                    rate?: string;
                    fc?: string;
                    fs?: string;
                    played: boolean;
                }
                const chartFriends: ChartFriend[] = [];

                shared.users.forEach(user => {
                    const uname = String(
                        user.remark ||
                            user.divingFish?.name ||
                            user.inGame?.name ||
                            user.inGame?.id ||
                            ""
                    );
                    if (!uname) return;

                    const detail = findDetailedScoreForChart(user.data?.detailed, chartInfo);

                    if (detail) {
                        chartFriends.push({
                            name: uname,
                            user,
                            achievements: detail.achievements,
                            ra: detail.ra,
                            rate: detail.rate,
                            fc: detail.fc,
                            fs: detail.fs,
                            played: true,
                        });
                    } else {
                        chartFriends.push({
                            name: uname,
                            user,
                            achievements: undefined,
                            ra: undefined,
                            rate: undefined,
                            fc: undefined,
                            fs: undefined,
                            played: false,
                        });
                    }
                });

                // 排名：已游玩按成绩降序，未游玩排最后
                chartFriends.sort((a, b) => {
                    if (a.played && b.played) {
                        return (b.achievements ?? 0) - (a.achievements ?? 0);
                    } else if (a.played) {
                        return -1;
                    } else if (b.played) {
                        return 1;
                    } else {
                        return 0;
                    }
                });

                chartFriendsScoresMap.value.set(chartInfo.id, chartFriends);
            });
        }
    );

    const currentChart = computed(() => {
        if (!props.chart) return null;
        if (props.chart.id === expandedChartId.value) return props.chart;
        return props.chart.music.charts.find(chart => chart.id === expandedChartId.value) ?? null;
    });
    const relatedCollections = computed(() => {
        const chart = currentChart.value;
        if (!chart) return [];
        return getRelatedCollectionsForChart(chart);
    });
    const hasRelatedCollectionCandidates = computed(
        () => plates.length + titles.length + icons.length + frames.length > 0
    );
    const currentChartScore = computed(() => {
        if (!props.chart || !currentChart.value) return null;
        if (props.chart.id === currentChart.value.id && props.chart.score) return props.chart.score;
        if (!currentUser.value || !currentUser.value.data.detailed) return null;
        const score = findDetailedScoreForChart(
            currentUser.value.data.detailed,
            currentChart.value
        );
        if (!score) return null;
        return chartScoreFromDF(score);
    });
    const currentDetailedScore = computed(() => {
        if (!currentUser.value?.data.detailed || !currentChart.value) return null;
        return (
            findDetailedScoreForChart(currentUser.value.data.detailed, currentChart.value) ?? null
        );
    });
    const currentScoreHistoryChartKey = computed(() => {
        if (currentDetailedScore.value) return getScoreHistoryChartKey(currentDetailedScore.value);
        if (!currentChart.value) return null;
        return `${currentChart.value.music.id}-${currentChart.value.info.grade}`;
    });

    function resetScoreHistoryView(): void {
        scoreHistoryRequestToken++;
        scoreHistoryExpanded.value = false;
        scoreHistoryEntries.value = [];
        scoreHistoryNextOffset.value = null;
        scoreHistoryLoading.value = false;
        scoreHistoryError.value = null;
        if (scoreHistoryCollapseItemRef.value) scoreHistoryCollapseItemRef.value.open = false;
    }

    async function loadScoreHistory(offset = 0): Promise<void> {
        const userUid = currentUser.value?.uid;
        const chartKey = currentScoreHistoryChartKey.value;
        if (!userUid || !chartKey) return;
        const token = ++scoreHistoryRequestToken;
        scoreHistoryLoading.value = true;
        scoreHistoryError.value = null;
        try {
            const page = await getScoreHistoryPage(userUid, chartKey, {
                offset,
                includePlayCountOnly: includePlayCountOnlyHistory.value,
            });
            if (token !== scoreHistoryRequestToken) return;
            scoreHistoryEntries.value =
                offset === 0 ? page.entries : [...scoreHistoryEntries.value, ...page.entries];
            scoreHistoryNextOffset.value = page.nextOffset;
        } catch (error) {
            if (token !== scoreHistoryRequestToken) return;
            console.error("Failed to load score history:", error);
            scoreHistoryError.value = "成绩历史加载失败";
        } finally {
            if (token === scoreHistoryRequestToken) scoreHistoryLoading.value = false;
        }
    }

    function openScoreHistory(): void {
        scoreHistoryExpanded.value = true;
        if (!scoreHistoryEntries.value.length && !scoreHistoryLoading.value)
            void loadScoreHistory();
    }

    function reloadScoreHistory(): void {
        void loadScoreHistory();
    }

    function loadMoreScoreHistory(): void {
        if (scoreHistoryNextOffset.value !== null)
            void loadScoreHistory(scoreHistoryNextOffset.value);
    }

    function setScoreHistoryFilter(includePlayCountOnly: boolean): void {
        if (includePlayCountOnlyHistory.value === includePlayCountOnly) return;
        includePlayCountOnlyHistory.value = includePlayCountOnly;
        scoreHistoryEntries.value = [];
        scoreHistoryNextOffset.value = null;
        if (scoreHistoryExpanded.value) {
            void loadScoreHistory();
        }
    }

    const displayedPlayCount = computed(() => {
        if (currentPlayCountEstimate.value && currentPlayCountEstimate.value.playCount !== null) {
            return currentPlayCountEstimate.value.displayText;
        }
        if (currentChartScore.value?.playCount) {
            return formatPlayCount(
                currentChartScore.value.playCount,
                currentChartScore.value.isPlayCountEstimated
            );
        }
        return null;
    });

    watch(
        [() => currentUser.value?.uid, currentScoreHistoryChartKey],
        async ([userUid, chartKey]) => {
            resetScoreHistoryView();
            currentPlayCountEstimate.value = null;
            if (userUid && chartKey) {
                const estimate = await getChartPlayCountEstimate(
                    userUid,
                    chartKey,
                    currentChartScore.value?.playCount
                );
                if (
                    currentUser.value?.uid === userUid &&
                    currentScoreHistoryChartKey.value === chartKey
                ) {
                    currentPlayCountEstimate.value = estimate;
                }
            }
        },
        { immediate: true }
    );

    function getCurrentScoreHistoryDisplayChanges() {
        if (!currentChartScore.value) return [];
        const score = currentChartScore.value;
        return [
            {
                label: "达成率",
                before: null,
                after:
                    typeof score.achievements === "number"
                        ? `${score.achievements.toFixed(4)}%`
                        : "未知",
            },
            { label: "DX 分", before: null, after: String(score.deluxeScore) },
            { label: "FC", before: null, after: String(score.comboStatus || "无").toUpperCase() },
            { label: "FS", before: null, after: String(score.syncStatus || "无").toUpperCase() },
            {
                label: "游玩次数",
                before: null,
                after:
                    displayedPlayCount.value ??
                    (score.playCount === undefined ? "未知" : `${score.playCount} 次`),
            },
        ];
    }

    const noteCounts = computed(() => {
        const notes = (currentChart.value?.info.notes ?? []) as Array<number | undefined>;
        const [tap = 0, hold = 0, slide = 0] = notes;
        const hasTouch = notes.length === 5 || currentChart.value?.music?.info.type === "DX";
        const touch = notes.length === 5 ? (notes[3] ?? 0) : 0;
        const brk = notes.length === 5 ? (notes[4] ?? 0) : (notes[3] ?? 0);
        let total = 0;
        for (const n of notes) total += n ?? 0;

        return {
            tap,
            hold,
            slide,
            touch,
            break: brk,
            total,
            hasTouch,
        };
    });

    // 计算排名
    function getRanks(scores: { achievements?: number; played: boolean }[]) {
        let lastScore: number | undefined = undefined;
        let lastRank = 1;
        let playedCount = 0;
        return scores.map(s => {
            if (!s.played) return "-";
            if (typeof s.achievements !== "number") return "-";
            playedCount++;
            if (lastScore === s.achievements) {
                return `#${lastRank}`;
            } else {
                lastRank = playedCount;
                lastScore = s.achievements;
                return `#${playedCount}`;
            }
        });
    }

    // 从缓存中加载项目位置
    async function loadChartPositionsFromCache() {
        if (!props.chart?.music?.charts) return;

        // 为每个难度加载项目位置
        for (const chartInfo of props.chart.music.charts) {
            try {
                const position = await getChartPositionFromCache(chartInfo, chartInfo.info.level);
                chartPositionMap.value.set(chartInfo.id, position);
            } catch (error) {
                console.error(
                    `Failed to get position for chart ${chartInfo.music.id}-${chartInfo.info.grade}:`,
                    error
                );
                chartPositionMap.value.set(chartInfo.id, "-");
            }
        }
    }

    // 指定难度的 Rating 阶段表
    const chartRatingTables = computed(() => {
        if (!currentChart.value)
            return {
                all: [],
                filtered: [],
                current: [],
            };

        const all = getDetailedRatingsByConstant(currentChart.value.info.constant);
        // 当前的和能吃分的
        const filtered =
            currentChartScore.value && currentChartScore.value.achievements
                ? getDetailedRatingsByConstant(
                      currentChart.value.info.constant,
                      currentChartScore.value.achievements
                  )
                : all;

        return {
            all,
            filtered,
            current: ratingDisplayMode.value === "完整" ? all : filtered,
        };
    });

    const availableRatingDisplayModes = computed<RatingDisplayMode[]>(() => {
        const modes: RatingDisplayMode[] = ["简洁"];
        if (chartRatingTables.value.filtered.length > 3) {
            modes.push("吃分");
        }
        modes.push("完整");
        return modes;
    });

    function resolveAvailableRatingDisplayMode(preferred: RatingDisplayMode): RatingDisplayMode {
        const available = availableRatingDisplayModes.value;
        if (available.includes(preferred)) return preferred;

        const preferredIndex = ratingModeOrder.indexOf(preferred);
        for (let i = preferredIndex - 1; i >= 0; i--) {
            const fallback = ratingModeOrder[i];
            if (available.includes(fallback)) return fallback;
        }

        return available[0] ?? "简洁";
    }

    // 获取指定难度的显示 Rating 阶段表
    function getDisplayedChartRaTable() {
        const raTable = chartRatingTables.value.current;

        if (ratingDisplayMode.value === "简洁") {
            // 简洁模式：显示第一个、最后两个，以及最后一个加分项
            if (raTable.length <= 3) {
                return raTable;
            }

            const displayItems = [raTable[0], ...raTable.slice(-2)];
            const baseRa = currentUserLowestRaInChartOrSection.value;

            if (typeof baseRa !== "number") {
                return displayItems;
            }

            const lastBonusItem = [...raTable].reverse().find(item => item.rating > baseRa);
            if (!lastBonusItem) {
                return displayItems;
            }

            const existed = displayItems.some(
                item =>
                    item.achievements === lastBonusItem.achievements &&
                    item.rating === lastBonusItem.rating
            );

            if (!existed) {
                displayItems.splice(1, 0, lastBonusItem);
            }

            return displayItems;
        } else {
            // 吃分和完整模式：显示全部
            return raTable;
        }
    }

    // 当前用户在指定类别的最低rating
    const currentUserLowestRaInSection = computed(() => {
        if (!currentUser.value || !props.chart) return null;
        const section = props.chart.music.info.isNew
            ? currentUser.value.data.b50?.dx
            : currentUser.value.data.b50?.sd;
        if (!section) return null;
        return section[section.length - 1].ra;
    });

    const currentUserLowestRaInChartOrSection = computed(() => {
        if (!props.chart) return null;

        const chart = currentChartScore.value ? currentChartScore.value.deluxeRating : null;
        const section = currentUserLowestRaInSection.value;

        if (!chart || !section) return chart || section;
        return Math.max(chart, section);
    });

    // 指定难度的好友成绩
    const chartFriendsScores = computed(() => {
        if (!currentChart.value) return [];
        return chartFriendsScoresMap.value.get(currentChart.value.id) || [];
    });

    // 获取当前谱面在对应难度的项目位置
    function getCurrentChartPosition(chartInfo: Chart): string {
        if (!props.chart) return "-";

        // 从缓存的Map中获取项目位置
        return chartPositionMap.value.get(chartInfo.id) || "-";
    }

    // 切换收藏状态
    function toggleFavorite(favoriteList: FavoriteList, chartInfo: Chart) {
        if (!props.chart?.music) return;

        const chartId = props.chart.music.id;
        const chartLevel = chartInfo.info.grade;

        const existingIndex = favoriteList.charts.findIndex(
            chart => chart.i === chartId && chart.d === chartLevel
        );

        if (existingIndex >= 0) {
            // 如果已收藏，则取消收藏
            favoriteList.charts.splice(existingIndex, 1);
        } else {
            // 如果未收藏，则添加收藏
            favoriteList.charts.push({
                i: chartId,
                d: chartLevel,
            } as FavoriteChart);
        }
    }

    function isFavoriteChart(favoriteList: FavoriteList, chartInfo: Chart | null): boolean {
        if (!chartInfo) return false;
        return favoriteList.charts.some(
            chart => chart.i === chartInfo.music.id && chart.d === chartInfo.info.grade
        );
    }

    // 新增收藏夹
    function newFavList() {
        void prompt({
            headline: "新增收藏夹",
            confirmText: "新增",
            cancelText: "取消",
            closeOnOverlayClick: true,
            closeOnEsc: true,
            onOpen: markDialogOpen,
            onClose: markDialogClosed,

            validator: value => {
                if (!value || value.trim() === "") {
                    return "收藏夹名称不能为空";
                }
                if (shared.favorites.some(fav => fav.name === value)) {
                    return "收藏夹已存在";
                }
                return true;
            },
            onConfirm: value => {
                shared.favorites.push({
                    uid: createFavoriteUid(),
                    name: value,
                    charts: [],
                });
                toggleFavorite(shared.favorites[shared.favorites.length - 1], props.chart!);
            },
        }).catch(() => undefined);
    }

    function showChartStats(stat: ChartStats) {
        dialog({
            headline: "谱面统计数据",
            body: `
                样本容量: ${stat.cnt}<br>
                拟合定数: ${stat.fit_diff}<br>
                平均达成率: ${stat.avg}<br>
                平均 DX 分: ${stat.avg_dx}<br>
                达成率标准差: ${stat.std_dev}<br>
            `,
            closeOnOverlayClick: true,
            closeOnEsc: true,
            onOpen: markDialogOpen,
            onClose: markDialogClosed,
        });
    }

    watch(
        availableRatingDisplayModes,
        () => {
            ratingDisplayMode.value = resolveAvailableRatingDisplayMode(ratingDisplayMode.value);
        },
        { immediate: true }
    );

    // 计算DX Score星星显示
    const dxScoreStarsCount = computed(() => {
        if (!currentChartScore.value || !currentChart.value) return 0;

        const currentScore = currentChartScore.value.deluxeScore;
        const maxScore = currentChart.value.info.deluxeScoreMax;

        if (!currentScore || !maxScore) return 0;

        return getDeluxeScoreTier(currentScore, maxScore);
    });

    const dxScoreStarsImg = computed(() => {
        return getDeluxeScoreStarsImg(dxScoreStarsCount.value);
    });

    function formatScoreChangedAt(timestamp: number): string {
        return new Date(timestamp).toLocaleString();
    }

    const isSavedInAnyFavoriteList = computed(() => {
        if (!currentChart.value) return false;
        return shared.favorites.some(fav => isFavoriteChart(fav, currentChart.value));
    });

    function getRelatedCollectionImageUrl(collection: Collection): string {
        const typePaths: Partial<Record<CollectionKind, string>> = {
            [CollectionKind.Icon]: "icon",
            [CollectionKind.Plate]: "plate",
            [CollectionKind.Frame]: "frame",
        };
        const path = typePaths[collection.type];
        return path ? getCollectionImageURL(path, collection.id) : "";
    }

    function getCollectionKindName(type: CollectionKind): string {
        const names: Partial<Record<CollectionKind, string>> = {
            [CollectionKind.Plate]: "姓名框",
            [CollectionKind.Title]: "称号",
            [CollectionKind.Icon]: "头像",
            [CollectionKind.Frame]: "背景",
        };
        return names[type] ?? "收藏品";
    }

    function openRelatedCollection(collection: Collection): void {
        if (!props.relatedCollectionDetails) return;
        relatedCollectionDialog.value = { open: true, collection };
    }

    function handleRelatedCollectionDialogOpen(open: boolean): void {
        relatedCollectionDialog.value.open = open;
    }
</script>

<style scoped>
    .icon-btn {
        height: 40px;
        min-width: 40px;
        padding: 0 4px;
        display: flex;
        align-items: center;
        justify-content: center;
    }
    .favicon-icon {
        width: 24px;
        height: 24px;
        display: block;
    }

    .song-header {
        display: flex;
        flex-direction: row;
        gap: 24px;
        padding: 16px 1.5rem;
        align-items: flex-start;
    }

    .song-cover-container {
        position: relative;
        width: 180px;
        height: 180px;
        flex-shrink: 0;
    }

    .song-cover {
        width: 100%;
        height: 100%;
        border-radius: 8px;
        object-fit: cover;
        box-shadow: 0 4px 12px rgba(0, 0, 0, 0.15);
    }

    .type-pill {
        position: absolute;
        top: 8px;
        left: 8px;
        z-index: 10;
        padding: 4px 12px;
        border-radius: 9999px;
        font-weight: 900;
        font-size: 0.75rem;
        line-height: 1;
        box-shadow: 0 2px 8px rgba(0, 0, 0, 0.25);
        color: white;
        background-color: #63acf8;
    }

    .type-pill[type="DX"] {
        background-color: white;
    }

    .type-pill[type="DX"] > span {
        background: linear-gradient(-20deg, #eb5639 55%, #efb03e 45%);
        background-clip: text;
        -webkit-background-clip: text;
        -webkit-text-fill-color: transparent;
    }

    .song-info {
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
        gap: 12px;
        padding-top: 8px;
    }

    .song-info-item {
        display: flex;
        align-items: center;
        gap: 10px;
        font-size: 0.95rem;
        color: rgb(var(--mdui-color-on-surface-variant));
        line-height: 1.4;
    }

    .song-info-item.clickable {
        cursor: pointer;
        transition: color 0.2s ease;
    }

    .song-info-item.clickable:hover {
        color: rgb(var(--mdui-color-primary));
    }

    .info-icon {
        font-size: 1.25rem;
        flex-shrink: 0;
        color: rgb(var(--mdui-color-primary));
    }

    .info-text {
        word-break: break-word;
        white-space: normal;
        overflow-wrap: anywhere;
    }

    .font-bold {
        font-weight: 600;
    }

    @media (max-width: 600px) {
        .song-header {
            gap: 12px;
            padding: 12px 1rem;
        }
        .song-cover-container {
            width: 130px;
            height: 130px;
        }
        .type-pill {
            top: 4px;
            left: 4px;
            padding: 2px 6px;
            font-size: 0.65rem;
        }
        .song-info {
            gap: 6px;
            padding-top: 0;
        }
        .song-info-item {
            font-size: 0.85rem;
            gap: 6px;
        }
        .info-icon {
            font-size: 1.1rem;
        }
    }

    .chip-container {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        padding: 16px 1.5rem;
    }
    .chip-container[center] {
        justify-content: center;
        padding: 16px 0 !important;
    }

    .related-collections-section {
        margin-top: 1rem;
        margin-bottom: 1rem;
    }

    .related-collections-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
    }

    .related-collections-header h3 {
        margin: 0;
    }

    .related-collections-summary {
        display: flex;
        align-items: center;
        gap: 6px;
        color: rgb(var(--mdui-color-on-surface-variant));
        font-size: 0.8rem;
        padding-right: 8px;
        white-space: nowrap;
    }

    .related-collections-content {
        padding-top: 10px;
    }

    .related-collection-meta,
    .related-collections-empty,
    .related-collections-state {
        color: rgb(var(--mdui-color-on-surface-variant));
        font-size: 0.8rem;
    }

    .related-collections-grid {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(170px, 1fr));
        gap: 8px;
    }

    .related-collection-card {
        min-width: 0;
        padding: 10px;
    }

    .related-collection-preview {
        display: flex;
        align-items: center;
        justify-content: center;
        height: 54px;
        min-width: 0;
    }

    .related-collection-image {
        display: block;
        width: 100%;
        height: 54px;
        object-fit: contain;
    }

    .related-collection-image.square {
        width: 54px;
        border-radius: var(--mdui-shape-corner-small);
    }

    .related-collection-name {
        margin-top: 6px;
        overflow: hidden;
        font-size: 0.85rem;
        font-weight: 500;
        text-align: center;
        text-overflow: ellipsis;
        white-space: nowrap;
    }

    .related-collection-meta {
        display: flex;
        justify-content: space-between;
        gap: 8px;
        margin-top: 4px;
    }

    .related-collections-state {
        display: flex;
        align-items: center;
        justify-content: center;
        min-height: 54px;
        gap: 8px;
    }

    .related-collections-state mdui-circular-progress {
        width: 20px;
        height: 20px;
    }

    .related-collections-empty {
        padding: 12px 0;
        text-align: center;
    }

    @media (max-width: 600px) {
        .related-collections-grid {
            grid-template-columns: repeat(2, minmax(0, 1fr));
        }
    }

    h3 {
        margin-bottom: 0;
    }
    .list-container {
        display: flex;
        justify-content: space-between;
        align-items: center;
        padding: 0.5rem 1.5rem 0.5rem 1rem;
    }
    .list-title {
        display: flex;
        flex-direction: column;
    }
    .description {
        color: rgb(var(--mdui-color-on-surface-variant));
        font-size: var(--mdui-typescale-body-medium-size);
        font-weight: var(--mdui-typescale-body-medium-weight);
        letter-spacing: var(--mdui-typescale-body-medium-tracking);
        line-height: var(--mdui-typescale-body-medium-line-height);
    }
    .friends-section {
        margin-top: 1rem;
    }
    .friend-score-row {
        display: flex;
        align-items: center;
        justify-content: flex-start;
        padding: 0.5rem 1.5rem 0.5rem 1rem;
        gap: 1rem;
    }

    @media (max-width: 480px) {
        .friend-score-row {
            padding: 0.5rem 1rem 0.5rem 0.75rem;
            gap: 0.5rem;
        }
    }

    .friend-rank {
        min-width: 2.5em;
        text-align: left;
        flex-shrink: 0;
    }

    @media (max-width: 480px) {
        .friend-rank {
            min-width: 2em;
            font-size: 0.9rem;
        }
    }

    .friend-name {
        font-weight: bold;
        min-width: 5em;
        text-align: left;
        flex-shrink: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }

    @media (max-width: 480px) {
        .friend-name {
            min-width: 3em;
            max-width: 4em;
            font-size: 0.9rem;
        }
    }

    .friend-achievement {
        min-width: 6em;
        text-align: right;
        flex: 1;
        font-family: monospace;
    }

    @media (max-width: 480px) {
        .friend-achievement {
            min-width: 4.5em;
            font-size: 0.85rem;
        }
    }

    .friend-fc,
    .friend-fs {
        min-width: 2.5em;
        text-align: center;
        flex-shrink: 0;
        display: flex;
        justify-content: center;
        align-items: center;
    }

    @media (max-width: 480px) {
        .friend-fc,
        .friend-fs {
            min-width: 2em;
        }
    }

    .icon {
        width: 24px;
        height: 24px;
        object-fit: contain;
    }

    @media (max-width: 480px) {
        .icon {
            width: 20px;
            height: 20px;
        }
    }

    .icon-placeholder {
        width: 24px;
        height: 24px;
        display: inline-block;
    }

    @media (max-width: 480px) {
        .icon-placeholder {
            width: 20px;
            height: 20px;
        }
    }
    .tab-header {
        display: flex;
        align-items: center;
        gap: 8px;
    }

    .score-summary {
        display: flex;
        flex-direction: column;
        padding: 0.5rem 1.25rem 0.25rem 1.25rem;
        /* margin-bottom: 1rem; */
        @media (max-width: 480px) {
            padding: 0.5rem 1rem 0.5rem 1rem;
            /* margin-bottom: 0.5rem; */
        }
    }

    .score-row-main {
        display: flex;
        align-items: center;
        justify-content: space-between;
        margin-bottom: 0.5rem;
        @media (max-width: 480px) {
            margin-bottom: 0.5rem;
        }
    }

    .score-row-secondary {
        display: flex;
        align-items: center;
        justify-content: space-between;
    }

    .rank-section {
        flex-shrink: 0;
        display: flex;
        align-items: center;
        justify-content: flex-start;
    }

    .rank-icon-large {
        height: 2.25rem;
        object-fit: cover;
        object-position: center;
    }

    @media (max-width: 480px) {
        .rank-icon-large {
            height: 1.75rem;
        }
    }

    .achievement-section {
        flex: 1;
        text-align: right;
        min-width: 0;
        display: flex;
        align-items: center;
        justify-content: flex-end;
    }

    .rating-display {
        display: flex;
        justify-content: flex-end;
        align-items: flex-end;
        flex-direction: column;
        gap: 0.25rem;
    }

    .rating-score-display {
        display: flex;
        align-items: center;
        justify-content: flex-end;
        gap: 0.5rem;
    }

    .rating-display .rating-value {
        font-size: 0.9rem;
        font-weight: 600;
        color: rgb(var(--mdui-color-tertiary));
        background: rgba(var(--mdui-color-tertiary), 0.15);
        padding: 0.2rem 0.5rem;
        border-radius: 6px;
        border: 1px solid rgba(var(--mdui-color-tertiary), 0.3);
        line-height: 1;
        box-shadow: 0 1px 2px rgba(var(--mdui-color-tertiary), 0.2);
    }

    @media (max-width: 480px) {
        .rating-display .rating-value {
            font-size: 0.8rem;
            padding: 0.15rem 0.4rem;
        }
    }

    .dx-score-display {
        display: flex;
        flex-direction: column;
        align-items: flex-end;
        justify-content: center;
        gap: 0.25rem;
        flex: 1;
        margin: 0 0.5rem;
    }

    .dx-score-value {
        font-size: 0.8rem;
        font-weight: 600;
        color: rgb(var(--mdui-color-on-surface-variant));
        background: rgba(var(--mdui-color-on-surface-variant), 0.08);
        padding: 0.15rem 0.4rem;
        border-radius: 4px;
        line-height: 1;
        font-family: monospace;
    }

    .dx-score-stars {
        display: flex;
        align-items: center;
        justify-content: center;
        margin-right: 0.05rem;
    }

    .dx-stars-img {
        height: 1rem;
        width: auto;
        object-fit: contain;
    }

    @media (max-width: 480px) {
        .dx-score-display {
            margin: 0 0.25rem;
            gap: 0.15rem;
        }

        .dx-score-value {
            font-size: 0.7rem;
            padding: 0.1rem 0.3rem;
        }

        .dx-stars-img {
            height: 0.8rem;
        }
    }

    .achievement-percentage {
        font-size: 2rem;
        font-weight: 700;
        color: rgb(var(--mdui-color-primary));
        line-height: 1;
        /* margin-bottom: 0.25rem; */
        word-break: break-all;
    }

    @media (max-width: 480px) {
        .achievement-percentage {
            font-size: 1.5rem;
        }
    }

    .score-badges {
        display: flex;
        flex-direction: row;
        align-items: center;
        gap: 6px;
        flex-shrink: 0;
    }

    .badge-slot {
        display: flex;
        align-items: center;
        justify-content: center;
        min-width: 2rem;
        min-height: 2rem;
    }

    .badge-icon {
        height: 2rem;
        object-fit: contain;
    }

    .badge-placeholder {
        width: 2rem;
        height: 2rem;
        display: inline-block;
    }

    @media (max-width: 480px) {
        .score-badges {
            gap: 4px;
        }

        .badge-slot {
            min-width: 1.5rem;
            min-height: 1.5rem;
        }

        .badge-icon {
            height: 1.5rem;
        }

        .badge-placeholder {
            width: 1.5rem;
            height: 1.5rem;
        }
    }

    /* 移除折叠面板相关样式，保留通用样式 */
    .collapse-header {
        display: flex;
        align-items: center;
        font-weight: 500;
        font-size: 1rem;
    }
    .collapse-content {
        padding: 0 1rem 1rem 1rem;
    }

    mdui-tabs {
        --mdui-color-surface: #6cf;
    }
    /* 难度标识样式 */
    .difficulty-badge {
        padding: 2px 12px;
        border-radius: 16px;
        font-weight: 600;
        font-size: 0.75rem;
        color: white;
        text-align: center;
        display: inline-block;
    }
    .difficulty-constant {
        font-size: 1rem;

        margin-top: 0.25rem;
        margin-bottom: -0.1rem;
    }

    .difficulty-0 {
        background: linear-gradient(45deg, #4caf50, #66bb6a);
    }

    .difficulty-1 {
        background: linear-gradient(45deg, #ff9800, #ffb74d);
    }

    .difficulty-2 {
        background: linear-gradient(45deg, #f44336, #ef5350);
    }

    .difficulty-3 {
        background: linear-gradient(45deg, #9c27b0, #ba68c8);
    }

    .difficulty-4 {
        background: linear-gradient(45deg, #ffffff, #f5f5f5);
        color: #333;
        border: 2px solid #9c27b0;
    }

    .difficulty-10 {
        background: linear-gradient(45deg, #ff5d91, #ff8a65);
    }

    .level-info {
        font-weight: 600;
        margin-right: 12px;
        color: rgb(var(--mdui-color-primary));
    }

    .notes-info {
        font-size: 0.875rem;
        color: rgb(var(--mdui-color-on-surface-variant));
        margin-left: auto;
    }

    .chart-search-urls {
        display: flex;
        justify-content: center;
        align-items: center;
        flex-wrap: wrap;
        align-content: center;
        gap: 0.5rem;
        padding: 0.5rem 0;
    }

    /* 谱面基本信息样式 */
    .chart-basic-info {
        width: 100%;
        padding: 1rem;
        margin-top: 0.5rem;
        margin-bottom: 1rem;
    }
    .chart-basic-info-header {
        display: flex;
        flex-direction: row;
        justify-content: space-between;
        align-items: center;
    }

    .info-row {
        display: flex;
        justify-content: space-between;
        align-items: flex-start;
        margin-bottom: 0.75rem;
    }

    .info-row:last-child {
        margin-bottom: 0;
    }

    .info-label {
        font-weight: 600;
        color: rgb(var(--mdui-color-on-surface));
        min-width: 80px;
    }

    .info-value {
        flex: 1;
        text-align: right;
        color: rgb(var(--mdui-color-on-surface-variant));
    }

    .info-value.notes-breakdown {
        text-align: right;
    }

    .notes-custom-table {
        border-collapse: collapse;
        border: 0;
        margin-left: auto;
        font-size: 0.875rem;
        color: rgb(var(--mdui-color-on-surface-variant));
    }

    .notes-custom-table td {
        padding: 0;
        border: 0;
        line-height: 1.4;
        white-space: nowrap;
    }

    .notes-custom-table tr + tr td {
        padding-top: 2px;
    }

    .notes-custom-table .note-type {
        text-align: right;
        padding-right: 0;
    }

    .notes-custom-table .note-separator {
        width: 1ch;
        padding: 0 0.25rem 0 0;
        text-align: center;
    }

    .notes-custom-table .note-count {
        min-width: 3ch;
        text-align: left;
        font-variant-numeric: tabular-nums;
    }

    .notes-custom-table .note-total td {
        padding-top: 4px;
        font-weight: 600;
        color: rgb(var(--mdui-color-primary));
    }

    .score-history-section {
        margin-top: 1rem;
        margin-bottom: 1rem;
    }

    .score-history-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
    }

    .score-history-header h3 {
        margin: 0;
    }

    .score-history-summary {
        display: flex;
        align-items: center;
        gap: 6px;
        padding-right: 8px;
    }

    .score-history-content {
        padding-top: 10px;
    }

    .score-history-event-header,
    .score-history-change {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 1rem;
    }

    .score-history-list {
        display: flex;
        flex-direction: column;
        gap: 0.75rem;
    }

    .score-history-event {
        padding: 0.75rem;
        border-radius: 10px;
        background: rgb(var(--mdui-color-surface-container));
    }

    .score-history-event-header {
        margin-bottom: 0.5rem;
    }

    .score-history-event-header time,
    .score-history-change {
        color: rgb(var(--mdui-color-on-surface-variant));
        font-size: 0.875rem;
    }

    .score-history-change + .score-history-change {
        margin-top: 0.25rem;
    }

    .score-history-state {
        display: flex;
        min-height: 5rem;
        align-items: center;
        justify-content: center;
        gap: 0.75rem;
        color: rgb(var(--mdui-color-on-surface-variant));
        text-align: center;
    }

    /* 移除折叠头部布局样式，保留需要的通用样式 */
    .header-left {
        display: flex;
        align-items: center;
        flex: 1;
    }

    .header-right {
        display: flex;
        align-items: center;
        gap: 12px;
        flex-shrink: 0;
    }

    .combo-icons {
        display: flex;
        align-items: center;
        gap: 2px;
    }

    .mini-icon {
        width: 16px;
        height: 16px;
    }

    .notes-info {
        font-size: 0.75rem;
        color: rgb(var(--mdui-color-on-surface-variant));
        opacity: 0.8;
    }
</style>

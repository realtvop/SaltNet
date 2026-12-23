import type { Chart } from "../music/type";
import type { User } from "../user/type";
import { getGameMusicId } from "../music/saltmeta";
import MusicSort from "../music/sort.json";
import { findDetailedScoreForChart } from "./scoreLookup";

/**
 * 在已排序谱面中查找特定难度下的项目位置
 * @param sortedCharts 已排序的谱面数据
 * @param chart 当前谱面信息
 * @param difficulty 难度等级（如 "ALL", "8+", "13" 等）
 * @returns 项目位置字符串，格式为 "位置/总数"
 */
export function findChartPosition(sortedCharts: Chart[], chart: Chart, difficulty: string): string {
    // 根据难度筛选
    let filteredCharts: Chart[];
    if (difficulty === "ALL") {
        filteredCharts = sortedCharts.filter(c => c.info.grade === chart.info.grade);
    } else {
        filteredCharts = sortedCharts.filter(c => c.info.level === difficulty);
    }

    // 找到当前谱面在筛选后列表中的位置
    const chartIndex = filteredCharts.findIndex(
        c =>
            c.id === chart.id ||
            (c.music.id === chart.music.id && c.info.grade === chart.info.grade)
    );

    if (chartIndex === -1) return "-";

    // 计算位置（从1开始计数，索引越小位置越靠后）
    const position = filteredCharts.length - chartIndex;
    const total = filteredCharts.length;

    return `${position}/${total + 1}`;
}

/**
 * 按照songs.vue中的逻辑对项目位置谱面排序
 * @param allCharts 所有谱面数据
 * @param userData 用户数据
 * @returns 排序后的谱面副本
 */
export function sortChartsForPosition(allCharts: Chart[], userData?: User | null): Chart[] {
    // 按照songs.vue中的逻辑进行排序
    let sortedCharts = [...allCharts];

    // 基础排序：按MusicSort索引和难度等级排序
    sortedCharts.sort(
        (a, b) =>
            MusicSort.indexOf(getGameMusicId(b.music.id)) +
            b.info.grade * 100000 -
            MusicSort.indexOf(getGameMusicId(a.music.id)) -
            a.info.grade * 100000
    );

    // 如果有用户数据，按达成率排序
    if (userData?.data?.detailed) {
        sortedCharts.sort((a, b) => {
            const chartDataA = findDetailedScoreForChart(userData.data.detailed, a);
            const chartDataB = findDetailedScoreForChart(userData.data.detailed, b);
            if (chartDataA?.achievements && chartDataB?.achievements)
                return chartDataB.achievements - chartDataA.achievements;
            if (chartDataA?.achievements) return -1;
            if (chartDataB?.achievements) return 1;
            return 0;
        });
    }

    return sortedCharts;
}

/**
 * 计算谱面在特定难度下的项目位置
 * @param chart 当前谱面信息
 * @param difficulty 难度等级（如 "ALL", "8+", "13" 等）
 * @param allCharts 所有谱面数据
 * @param userData 用户数据
 * @returns 项目位置字符串，格式为 "位置/总数"
 */
export function getChartPositionByDifficulty(
    chart: Chart,
    difficulty: string,
    allCharts: Chart[],
    userData?: User | null
): string {
    if (!allCharts.length) return "-";

    return findChartPosition(sortChartsForPosition(allCharts, userData), chart, difficulty);
}

/**
 * 为谱面列表添加项目位置信息
 * @param charts 谱面列表
 * @returns 带有项目位置信息的谱面列表
 */
export function addPositionToCharts(charts: Chart[]): Chart[] {
    // 给所有符合难度条件的曲目添加原始排序索引
    const chartsWithOriginalIndex = charts.map((chart, index) => ({
        ...chart,
        originalIndex: charts.length - index,
        totalInDifficulty: charts.length,
        index: `${charts.length - index}/${charts.length + 1}`,
    }));

    return chartsWithOriginalIndex;
}

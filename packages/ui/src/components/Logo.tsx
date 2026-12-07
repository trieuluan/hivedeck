import { useId } from "react";
import { cn } from "../lib/cn";

const HEX_FLOW_PATH_1 =
  "M 1009.72 618.35 L 1011.32 618.139 C 1037.7 614.914 1068.41 624.06 1089.29 640.377 C 1112.52 658.25 1127.39 684.88 1130.42 714.034 C 1137.78 779.108 1093.28 816.674 1041.68 842.867 C 1025.69 850.985 1009.38 862.096 993.496 870.872 C 981.026 877.76 966.453 886.152 954.879 894.258 C 936.329 907.184 920.165 923.234 907.108 941.692 C 875.654 986.401 877.684 1021.34 877.802 1073.08 L 877.977 1139 C 878.018 1156.78 878.615 1176.13 874.789 1193.46 C 870.784 1211.37 862.755 1228.14 851.31 1242.49 C 831.438 1267.04 806.305 1279.47 775.247 1282.56 C 746.833 1284.65 722.893 1278.75 699.673 1261.58 C 675.951 1243.77 660.236 1217.3 655.957 1187.94 C 653.12 1168.89 653.945 1141.05 653.985 1121.15 L 654.016 1025.98 L 653.948 935.495 C 653.83 888.447 651.6 849.53 681.796 809.513 C 702.714 781.792 731.796 767.694 761.124 751.045 C 782.052 739.165 802.886 727.117 823.622 714.904 L 911.097 664.252 C 941.73 646.321 974.361 623.375 1009.72 618.35 z";

const HEX_FLOW_PATH_2 =
  "M 1271.41 762.379 C 1271.72 762.33 1272.02 762.28 1272.32 762.231 C 1382.78 755.495 1432.66 893.737 1344.13 959.954 C 1331.17 970.205 1315.98 976.43 1301.66 984.251 C 1270.1 1001.49 1232.84 1015.54 1203.03 1035.32 C 1185.38 1047.03 1170.06 1061.91 1157.82 1079.2 C 1144.72 1097.19 1135.8 1117.87 1131.71 1139.74 C 1127.5 1161.19 1128.7 1185.91 1128.78 1208.03 L 1129 1289.62 C 1129.04 1307.83 1129.63 1324.53 1126.31 1342.57 C 1117.83 1388.78 1080.81 1422.37 1034.13 1428.01 C 1005.68 1431.61 976.98 1423.68 954.409 1406 C 908.531 1370.27 913 1327.15 913.018 1275.12 L 913.086 1179.18 L 913.221 1079.37 C 913.347 1033.32 910.487 996.499 941.277 957.838 C 950.324 946.41 960.936 936.313 972.799 927.845 C 988.317 916.675 1008.11 905.84 1024.84 895.871 L 1113.51 843.191 L 1186.08 799.744 C 1214.96 782.432 1237.12 766.362 1271.41 762.379 z";

const HEX_FLOW_PATH_3 =
  "M 1270.68 1049.38 C 1281 1047.84 1298.43 1049.72 1308.53 1052.23 C 1337.96 1059.42 1363.25 1078.16 1378.69 1104.23 C 1394.05 1130.31 1398.24 1161.47 1390.33 1190.68 C 1376.9 1242.15 1340.45 1261.47 1298.67 1285.67 L 1240.56 1319.57 C 1214.43 1334.67 1184.92 1352.45 1158.33 1366.25 C 1167.84 1336.94 1166.04 1315.11 1166.02 1284.93 L 1165.9 1197.88 C 1165.88 1179.05 1165.07 1160.03 1169.21 1141.57 C 1172.79 1125.13 1180.07 1109.73 1190.51 1096.53 C 1212.1 1069.04 1236.1 1053.54 1270.68 1049.38 z";

/**
 * Minimalist geometric Hex-Flow vector mark — the HiveKanban brand mark.
 */
export function HiveKanbanMark({
  size = 22,
  className,
}: {
  size?: number;
  className?: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="592 573 900 900"
      fill="none"
      aria-hidden="true"
      className={cn("flex-none", className)}
    >
      <path d={HEX_FLOW_PATH_1} fill="currentColor" />
      <path d={HEX_FLOW_PATH_2} fill="currentColor" />
      <path d={HEX_FLOW_PATH_3} fill="currentColor" />
    </svg>
  );
}

/** Backwards-compatible alias for callers referencing `FeatherCaret`. */
export const FeatherCaret = HiveKanbanMark;

/**
 * The HiveKanban wordmark, on a single line. Sizes are fixed in px so the
 * wordmark keeps its size even when the app's root font scale changes.
 */
export function BrandWordmark({ className }: { className?: string }) {
  return (
    <span
      data-brand-wordmark
      aria-label="HiveKanban"
      className={cn(
        "flex items-baseline gap-2 font-ibm-plex-mono select-none",
        className,
      )}
    >
      <span
        aria-hidden="true"
        className="text-xl font-extrabold leading-none tracking-[0.14em] text-high"
      >
        HIVE
      </span>
      <span
        aria-hidden="true"
        className="text-xl font-extrabold leading-none tracking-[0.14em] text-brand"
      >
        KANBAN
      </span>
    </span>
  );
}

/**
 * Full lockup: mark beside the wordmark. Used where both the
 * mark and the wordmark should appear together (e.g. the header rail).
 */
export function BrandLockup({ className }: { className?: string }) {
  const uid = useId().replace(/:/g, "");
  const grad1Id = `hk-lockup-g1-${uid}`;
  const grad2Id = `hk-lockup-g2-${uid}`;

  return (
    <span className={cn("flex items-center gap-2.5", className)}>
      <svg
        viewBox="462 443 1160 1160"
        aria-hidden="true"
        className="size-7 shrink-0 rounded-md"
      >
        <defs>
          <linearGradient
            id={grad1Id}
            gradientUnits="userSpaceOnUse"
            x1="1194.26"
            y1="1403.38"
            x2="1107.7"
            y2="786.203"
          >
            <stop offset="0" stopColor="rgb(241,75,30)" />
            <stop offset="1" stopColor="rgb(247,124,38)" />
          </linearGradient>
          <linearGradient
            id={grad2Id}
            gradientUnits="userSpaceOnUse"
            x1="862.424"
            y1="1287.05"
            x2="904.418"
            y2="611.197"
          >
            <stop offset="0" stopColor="rgb(244,92,31)" />
            <stop offset="1" stopColor="rgb(249,164,49)" />
          </linearGradient>
        </defs>
        <rect
          x="462"
          y="443"
          width="1160"
          height="1160"
          rx="250"
          fill="#121215"
        />
        <path d={HEX_FLOW_PATH_1} fill={`url(#${grad2Id})`} />
        <path d={HEX_FLOW_PATH_2} fill={`url(#${grad1Id})`} />
        <path d={HEX_FLOW_PATH_3} fill="rgb(242,90,32)" />
      </svg>
      <BrandWordmark />
    </span>
  );
}

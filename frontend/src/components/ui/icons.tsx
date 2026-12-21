/**
 * MarketLens icon set — original thin-stroke glyphs drawn for a TradingView-
 * like UI (24x24 grid, 1.5px default stroke, round caps/joins).
 *
 * Every icon is a forwardRef SVG component with the props the app relied on
 * from lucide-react (size, strokeWidth, absoluteStrokeWidth, className, …), so
 * call sites only change their import path.
 */
import {
  forwardRef,
  type ForwardRefExoticComponent,
  type ReactNode,
  type RefAttributes,
  type SVGProps,
} from "react";

export interface IconProps extends Omit<SVGProps<SVGSVGElement>, "ref"> {
  size?: number | string;
  strokeWidth?: number | string;
  /** Keep the stroke at `strokeWidth` CSS pixels regardless of `size`. */
  absoluteStrokeWidth?: boolean;
}

export type IconComponent = ForwardRefExoticComponent<
  IconProps & RefAttributes<SVGSVGElement>
>;

function createIcon(name: string, body: ReactNode): IconComponent {
  const Icon = forwardRef<SVGSVGElement, IconProps>(function Icon(
    {
      size = 24,
      strokeWidth = 1.5,
      absoluteStrokeWidth = false,
      className,
      children,
      ...rest
    },
    ref,
  ) {
    const stroke = absoluteStrokeWidth
      ? (Number(strokeWidth) * 24) / Number(size)
      : strokeWidth;
    return (
      <svg
        ref={ref}
        xmlns="http://www.w3.org/2000/svg"
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={stroke}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        data-icon={name}
        className={className ? `icon ${className}` : "icon"}
        {...rest}
      >
        {body}
        {children}
      </svg>
    );
  });
  Icon.displayName = name;
  return Icon;
}

const dot = (cx: number, cy: number, r = 1.1) => (
  <circle cx={cx} cy={cy} r={r} fill="currentColor" stroke="none" />
);
const ring = <circle cx="12" cy="12" r="9" />;
const slash = <path d="M4 4l16 16" />;
const shield = <path d="M12 3l7 3v6c0 4.5-3 7.6-7 9-4-1.4-7-4.5-7-9V6z" />;
const bell = <path d="M6 16v-5a6 6 0 0112 0v5l2 2H4zM10 20.5a2 2 0 004 0" />;
const cloud = <path d="M7 18h10a4 4 0 00.5-8A5.5 5.5 0 006.6 11.6 3.3 3.3 0 007 18z" />;
const folder = <path d="M3 6a1 1 0 011-1h5l2 2h9a1 1 0 011 1v10a1 1 0 01-1 1H4a1 1 0 01-1-1z" />;
const file = <path d="M14 3H6a1 1 0 00-1 1v16a1 1 0 001 1h12a1 1 0 001-1V8zM14 3v5h5" />;
const monitor = <path d="M4 4h16a1 1 0 011 1v10a1 1 0 01-1 1H4a1 1 0 01-1-1V5a1 1 0 011-1zM8 20h8M12 16v4" />;
const star = <path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z" />;
const eye = (
  <>
    <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
    <circle cx="12" cy="12" r="3" />
  </>
);
const lockBody = <rect x="5" y="11" width="14" height="10" rx="2" />;
const server = (
  <>
    <rect x="4" y="4" width="16" height="7" rx="1" />
    <rect x="4" y="13" width="16" height="7" rx="1" />
    {dot(8, 7.5)}
    {dot(8, 16.5)}
  </>
);
const bookOpen = <path d="M12 6.5C10 5 7 4.5 3 5v13c4-.5 7 0 9 1.5 2-1.5 5-2 9-1.5V5c-4-.5-7 0-9 1.5zM12 6.5v13" />;
const alarmFrame = <path d="M5 3.5L2.5 6M19 3.5L21.5 6" />;
const loader = <path d="M12 3a9 9 0 109 9" />;
const maximize = <path d="M14 4h6v6M10 20H4v-6M20 4l-6.5 6.5M4 20l6.5-6.5" />;
const minimize = <path d="M4 14h6v6M20 10h-6V4M14 10l6.5-6.5M3.5 20.5L10 14" />;
const grid3 = (
  <>
    <rect x="3.5" y="3.5" width="17" height="17" rx="1" />
    <path d="M9.2 3.5v17M14.8 3.5v17M3.5 9.2h17M3.5 14.8h17" />
  </>
);
/** Two candles split by a dashed vertical line (Chart settings → Session breaks). */
const sessionBreaks = (
  <>
    <path d="M12 3.5v2.5M12 9v2.5M12 14.5v2.5M12 20v.5" />
    <rect x="4.5" y="8.5" width="3.5" height="7" rx=".5" />
    <path d="M6.25 5.5v3M6.25 15.5v3" />
    <rect x="16" y="6.5" width="3.5" height="8" rx=".5" />
    <path d="M17.75 4v2.5M17.75 14.5v4" />
  </>
);
const alertCircle = (
  <>
    {ring}
    <path d="M12 7.5v5.5" />
    {dot(12, 16.3)}
  </>
);
const alertTriangle = (
  <>
    <path d="M12 3.5L21.5 20h-19z" />
    <path d="M12 9.5v5" />
    {dot(12, 17.3)}
  </>
);
const circleCheck = (
  <>
    {ring}
    <path d="M8 12.5l3 3 5-6" />
  </>
);
const lockOpen = (
  <>
    {lockBody}
    <path d="M8 11V8a4 4 0 017.6-1.8" />
  </>
);

export const Activity = createIcon("Activity", <path d="M3 12h4l3-8 4 16 3-8h4" />);
export const AlarmClock = createIcon("AlarmClock", <><circle cx="12" cy="13" r="7" /><path d="M12 9.5V13l2.5 2" />{alarmFrame}</>);
export const AlarmClockPlus = createIcon("AlarmClockPlus", <><circle cx="12" cy="13" r="7" /><path d="M12 10v6M9 13h6" />{alarmFrame}</>);
export const AlertCircle = createIcon("AlertCircle", alertCircle);
export const CircleAlert = createIcon("CircleAlert", alertCircle);
export const AlertTriangle = createIcon("AlertTriangle", alertTriangle);
export const TriangleAlert = createIcon("TriangleAlert", alertTriangle);
export const Archive = createIcon("Archive", <path d="M3 5h18v4H3zM5 9v10h14V9M10 13h4" />);
export const ArrowDown = createIcon("ArrowDown", <path d="M12 4v16M6 14l6 6 6-6" />);
export const ArrowDownAZ = createIcon("ArrowDownAZ", <path d="M7 4v16M3.5 16.5L7 20l3.5-3.5M14 4h5l-5 6h5M14 20l2.5-6 2.5 6M14.8 18h3.4" />);
export const ArrowDownRight = createIcon("ArrowDownRight", <path d="M6 6l12 12M18 9v9H9" />);
export const ArrowLeft = createIcon("ArrowLeft", <path d="M20 12H4M10 6l-6 6 6 6" />);
export const ArrowRight = createIcon("ArrowRight", <path d="M4 12h16M14 6l6 6-6 6" />);
export const ArrowUp = createIcon("ArrowUp", <path d="M12 20V4M6 10l6-6 6 6" />);
export const ArrowUpRight = createIcon("ArrowUpRight", <path d="M6 18L18 6M9 6h9v9" />);
export const Ban = createIcon("Ban", <>{ring}<path d="M5.6 5.6l12.8 12.8" /></>);
export const BarChart3 = createIcon("BarChart3", <path d="M4 4v16h16M8.5 16v-5M12.5 16V7M16.5 16v-8" />);
export const Bell = createIcon("Bell", bell);
export const BellOff = createIcon("BellOff", <>{bell}{slash}</>);
export const Bitcoin = createIcon("Bitcoin", <path d="M8 5h6a3 3 0 010 6H8zM8 11h7a3.5 3.5 0 010 7H8zM8 5v13M10 3v2M13 3v2M10 18v2.5M13 18v2.5" />);
export const Bold = createIcon("Bold", <path d="M7 5h6a3.5 3.5 0 010 7H7zM7 12h7a3.5 3.5 0 010 7H7z" />);
export const BookOpen = createIcon("BookOpen", bookOpen);
export const BookOpenCheck = createIcon("BookOpenCheck", <>{bookOpen}<path d="M14.5 11.5l1.8 1.8 3.2-3.3" /></>);
export const Bot = createIcon("Bot", <><rect x="5" y="8" width="14" height="11" rx="2" /><path d="M12 5v3M3 12.5v3M21 12.5v3M9.5 16.5h5" />{dot(12, 4)}{dot(9.5, 12.5)}{dot(14.5, 12.5)}</>);
export const Braces = createIcon("Braces", <path d="M8 4H7a2 2 0 00-2 2v3a3 3 0 01-2 3 3 3 0 012 3v3a2 2 0 002 2h1M16 4h1a2 2 0 012 2v3a3 3 0 002 3 3 3 0 00-2 3v3a2 2 0 01-2 2h-1" />);
export const Brush = createIcon("Brush", <path d="M4 20.5c2.8.3 5-1.4 5.2-3.7a2.6 2.6 0 015.1.2M12.5 15.5l8-10.2a1.5 1.5 0 00-2.3-1.8L9.5 12.6" />);
export const Building2 = createIcon("Building2", <path d="M4 21V5l8-2v18M12 9h8v12M2 21h20M7 8h2M7 12h2M7 16h2M15 13h2M15 17h2" />);
export const CalendarClock = createIcon("CalendarClock", <path d="M12 21H5a2 2 0 01-2-2V7a2 2 0 012-2h14a2 2 0 012 2v4M3 10h18M8 3v4M16 3v4M17 14v3l2 1M21.5 17.5a4.5 4.5 0 11-9 0 4.5 4.5 0 019 0z" />);
export const CalendarDays = createIcon("CalendarDays", <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" />{dot(8, 14)}{dot(12, 14)}{dot(16, 14)}{dot(8, 17.5)}{dot(12, 17.5)}</>);
export const Camera = createIcon("Camera", <><path d="M4 8h3l2-3h6l2 3h3a1 1 0 011 1v9a1 1 0 01-1 1H4a1 1 0 01-1-1V9a1 1 0 011-1z" /><circle cx="12" cy="13" r="3.5" /></>);
export const Cat = createIcon("Cat", <><path d="M5 20V9L3.5 4l4.5 3h8l4.5-3L19 9v11zM10.5 16.5l1.5 1 1.5-1" />{dot(9, 13)}{dot(15, 13)}</>);
export const ChartCandlestick = createIcon("ChartCandlestick", <><path d="M7 3v3M7 15v6M17 3v6M17 17v4" /><rect x="5" y="6" width="4" height="9" rx="0.5" /><rect x="15" y="9" width="4" height="8" rx="0.5" /></>);
export const ChartNoAxesCombined = createIcon("ChartNoAxesCombined", <path d="M6 20v-5M12 20V10M18 20v-7M4.5 10.5l5-5 4 3 6-5" />);
export const Check = createIcon("Check", <path d="M5 12.5l4.5 4.5L19 7.5" />);
export const CheckCircle2 = createIcon("CheckCircle2", circleCheck);
export const CircleCheck = createIcon("CircleCheck", circleCheck);
export const ChevronDown = createIcon("ChevronDown", <path d="M6 9l6 6 6-6" />);
export const ChevronLeft = createIcon("ChevronLeft", <path d="M15 6l-6 6 6 6" />);
export const ChevronRight = createIcon("ChevronRight", <path d="M9 6l6 6-6 6" />);
export const ChevronUp = createIcon("ChevronUp", <path d="M6 15l6-6 6 6" />);
export const ChevronsLeft = createIcon("ChevronsLeft", <path d="M17 6l-6 6 6 6M11 6l-6 6 6 6" />);
export const ChevronsRight = createIcon("ChevronsRight", <path d="M7 6l6 6-6 6M13 6l6 6-6 6" />);
export const ChevronsDownUp = createIcon("ChevronsDownUp", <path d="M7 4l5 5 5-5M7 20l5-5 5 5" />);
export const ChevronsUpDown = createIcon("ChevronsUpDown", <path d="M7 9l5-5 5 5M7 15l5 5 5-5" />);
export const CircleDashed = createIcon("CircleDashed", <circle cx="12" cy="12" r="9" strokeDasharray="3 3" />);
export const CircleDot = createIcon("CircleDot", <>{ring}{dot(12, 12, 2.5)}</>);
export const CircleOff = createIcon("CircleOff", <>{ring}{slash}</>);
export const CirclePause = createIcon("CirclePause", <>{ring}<path d="M10 9v6M14 9v6" /></>);
export const CirclePlay = createIcon("CirclePlay", <>{ring}<path d="M10 8.5v7l5.5-3.5z" /></>);
export const Clipboard = createIcon("Clipboard", <><rect x="5" y="4.5" width="14" height="16.5" rx="2" /><rect x="9" y="2.5" width="6" height="4" rx="1" /></>);
export const Clock3 = createIcon("Clock3", <>{ring}<path d="M12 7v5h4" /></>);
export const Cloud = createIcon("Cloud", cloud);
export const CloudAlert = createIcon("CloudAlert", <>{cloud}<path d="M12 11v2.5" />{dot(12, 15.5)}</>);
export const CloudOff = createIcon("CloudOff", <>{cloud}{slash}</>);
export const Code2 = createIcon("Code2", <path d="M8 7l-5 5 5 5M16 7l5 5-5 5M14 4l-4 16" />);
export const Coins = createIcon("Coins", <path d="M3 7c0-1.7 2.9-3 6.5-3S16 5.3 16 7s-2.9 3-6.5 3S3 8.7 3 7zM3 7v5c0 1.7 2.9 3 6.5 3M16 7v3M8 14c0-1.7 2.9-3 6.5-3s6.5 1.3 6.5 3-2.9 3-6.5 3S8 15.7 8 14zM8 14v4c0 1.7 2.9 3 6.5 3s6.5-1.3 6.5-3v-4" />);
export const Copy = createIcon("Copy", <><rect x="8" y="8" width="12" height="12" rx="1.5" /><path d="M16 8V5a1 1 0 00-1-1H5a1 1 0 00-1 1v10a1 1 0 001 1h3" /></>);
export const CornerDownLeft = createIcon("CornerDownLeft", <path d="M20 5v6a3 3 0 01-3 3H5M9 10l-4 4 4 4" />);
export const Download = createIcon("Download", <path d="M12 4v11M7 10l5 5 5-5M4 19.5h16" />);
export const Upload = createIcon("Upload", <path d="M12 15V4M7 9l5-5 5 5M4 19.5h16" />);
export const Edit3 = createIcon("Edit3", <path d="M14.5 5.5l4 4L8 20H4v-4zM12.5 20.5h8" />);
export const Eraser = createIcon("Eraser", <path d="M6.5 16.5l9.5-9.5 5 5-8 8h-4zM11.5 11.5l5 5M13 21h8" />);
export const ExternalLink = createIcon("ExternalLink", <path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 01-1 1H5a1 1 0 01-1-1V7a1 1 0 011-1h5" />);
export const Eye = createIcon("Eye", eye);
export const EyeOff = createIcon("EyeOff", <>{eye}{slash}</>);
export const FileCheck2 = createIcon("FileCheck2", <>{file}<path d="M9 14l2 2 4-4" /></>);
export const FilePlus2 = createIcon("FilePlus2", <>{file}<path d="M12 11v6M9 14h6" /></>);
export const FileSpreadsheet = createIcon("FileSpreadsheet", <>{file}<path d="M8 12.5h8M8 16.5h8M12 12.5v6" /></>);
export const Flag = createIcon("Flag", <path d="M5 21V4M5 4h12l-2 4 2 4H5" />);
export const Folder = createIcon("Folder", folder);
export const FolderMinus = createIcon("FolderMinus", <>{folder}<path d="M9 13h6" /></>);
export const FolderOpen = createIcon("FolderOpen", <path d="M3 18V6a1 1 0 011-1h5l2 2h7a1 1 0 011 1v2M3 18l3-7h16l-3 7z" />);
export const FolderPlus = createIcon("FolderPlus", <>{folder}<path d="M12 10v6M9 13h6" /></>);
export const Gamepad2 = createIcon("Gamepad2", <><path d="M7 8h10a4 4 0 014 4v2a3 3 0 01-5.5 1.6L14 14h-4l-1.5 1.6A3 3 0 013 14v-2a4 4 0 014-4zM8 10.5v3M6.5 12h3" />{dot(15.5, 11)}{dot(17.5, 13)}</>);
export const Gauge = createIcon("Gauge", <><path d="M4 17a8 8 0 1116 0M12 17l4-5" />{dot(12, 17)}</>);
export const Globe2 = createIcon("Globe2", <>{ring}<path d="M3 12h18M12 3c2.5 2.5 3.8 5.5 3.8 9s-1.3 6.5-3.8 9M12 3c-2.5 2.5-3.8 5.5-3.8 9s1.3 6.5 3.8 9" /></>);
export const Grid3X3 = createIcon("Grid3X3", grid3);
export const Grid3x3 = createIcon("Grid3x3", grid3);
export const SessionBreaks = createIcon("SessionBreaks", sessionBreaks);
export const GripVertical = createIcon("GripVertical", <>{dot(9, 6)}{dot(15, 6)}{dot(9, 12)}{dot(15, 12)}{dot(9, 18)}{dot(15, 18)}</>);
export const Hash = createIcon("Hash", <path d="M5 9h15M4 15h15M10 3L8 21M16 3l-2 18" />);
export const Heart = createIcon("Heart", <path d="M12 20s-8-4.5-8-10a4.5 4.5 0 018-2.8A4.5 4.5 0 0120 10c0 5.5-8 10-8 10z" />);
export const Image = createIcon("Image", <><rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="9" cy="10" r="2" /><path d="M21 16l-5-5L5 20" /></>);
export const Info = createIcon("Info", <>{ring}<path d="M12 11v6" />{dot(12, 7.7)}</>);
export const Italic = createIcon("Italic", <path d="M10 5h8M6 19h8M14 5l-4 14" />);
export const KeyRound = createIcon("KeyRound", <><circle cx="8" cy="15.5" r="4.5" /><path d="M11.3 12.2L20 3.5M16 7.5l2.5 2.5M18.5 5l2 2" /></>);
export const Languages = createIcon("Languages", <path d="M4 6h9M8.5 4v2M6 6c1 4 3.8 7 7 8M11 6c-1 4-3.8 7-7 8M13 20l4-9 4 9M14.4 17h5.2" />);
export const Layers = createIcon("Layers", <path d="M12 4l9 5-9 5-9-5zM3 13.5l9 5 9-5" />);
export const LayoutGrid = createIcon("LayoutGrid", <><rect x="4" y="4" width="7" height="7" rx="1" /><rect x="13" y="4" width="7" height="7" rx="1" /><rect x="4" y="13" width="7" height="7" rx="1" /><rect x="13" y="13" width="7" height="7" rx="1" /></>);
export const LayoutTemplate = createIcon("LayoutTemplate", <><rect x="3" y="4" width="18" height="6" rx="1" /><rect x="3" y="13" width="8" height="7" rx="1" /><rect x="14" y="13" width="7" height="7" rx="1" /></>);
export const Lightbulb = createIcon("Lightbulb", <path d="M9 18h6M10 21h4M8.5 14.5a6 6 0 117 0c-.9.8-1.5 1.8-1.5 3h-4c0-1.2-.6-2.2-1.5-3z" />);
export const Link2 = createIcon("Link2", <path d="M9 17H7a5 5 0 010-10h2M15 7h2a5 5 0 010 10h-2M8 12h8" />);
export const List = createIcon("List", <><path d="M8.5 6h12M8.5 12h12M8.5 18h12" />{dot(4.5, 6)}{dot(4.5, 12)}{dot(4.5, 18)}</>);
export const ListChecks = createIcon("ListChecks", <path d="M11 6h9M11 12h9M11 18h9M3.5 6l1.5 1.5L8 4.5M3.5 12l1.5 1.5L8 10.5M3.5 18l1.5 1.5L8 16.5" />);
export const ListFilter = createIcon("ListFilter", <path d="M4 7h16M7 12h10M10 17h4" />);
export const ListTree = createIcon("ListTree", <path d="M4 5h16M9 11h11M9 17h11M5 5v12h4M5 11h4" />);
export const Loader2 = createIcon("Loader2", loader);
export const LoaderCircle = createIcon("LoaderCircle", loader);
export const Lock = createIcon("Lock", <>{lockBody}<path d="M8 11V8a4 4 0 018 0v3" /></>);
export const LockKeyhole = createIcon("LockKeyhole", <>{lockBody}<path d="M8 11V8a4 4 0 018 0v3M12 15v2.5" /></>);
export const LockOpen = createIcon("LockOpen", lockOpen);
export const Unlock = createIcon("Unlock", lockOpen);
/** TradingView's "Anchor drawing" toolbar toggle. */
export const Anchor = createIcon("Anchor", <path d="M12 8a2.5 2.5 0 100-5 2.5 2.5 0 000 5zM12 8v13M8.5 11.5h7M5 14.5a7 7 0 0014 0" />);
export const LogOut = createIcon("LogOut", <path d="M9 21H5a1 1 0 01-1-1V4a1 1 0 011-1h4M16 17l5-5-5-5M21 12H9" />);
export const Magnet = createIcon("Magnet", <path d="M5 4h4v8a3 3 0 006 0V4h4v8a7 7 0 01-14 0zM5 8.5h4M15 8.5h4" />);
/** TradingView's "Strong magnet": the magnet with filled pole tips. */
export const MagnetStrong = createIcon("MagnetStrong", <><path d="M5 4h4v8a3 3 0 006 0V4h4v8a7 7 0 01-14 0z" /><path d="M5 4h4v4.5H5zM15 4h4v4.5h-4z" fill="currentColor" /></>);
export const MailCheck = createIcon("MailCheck", <path d="M21 12V6a1 1 0 00-1-1H4a1 1 0 00-1 1v12a1 1 0 001 1h9M3 6l9 7 9-7M15 19l2 2 4-4" />);
export const Maximize = createIcon("Maximize", maximize);
export const Maximize2 = createIcon("Maximize2", maximize);
export const Menu = createIcon("Menu", <path d="M4 7h16M4 12h16M4 17h16" />);
export const MessageCircle = createIcon("MessageCircle", <path d="M20.5 12a8.5 8.5 0 01-12.6 7.4L3.5 20.5l1.1-4.4A8.5 8.5 0 1120.5 12z" />);
export const MessageSquare = createIcon("MessageSquare", <path d="M20 15a1 1 0 01-1 1H8l-4 4V5a1 1 0 011-1h14a1 1 0 011 1z" />);
export const Minimize = createIcon("Minimize", minimize);
export const Minimize2 = createIcon("Minimize2", minimize);
export const Minus = createIcon("Minus", <path d="M5 12h14" />);
export const Monitor = createIcon("Monitor", monitor);
export const MonitorCheck = createIcon("MonitorCheck", <>{monitor}<path d="M9 10l2 2 4-4" /></>);
export const MonitorUp = createIcon("MonitorUp", <>{monitor}<path d="M12 13V7M9.5 9.5L12 7l2.5 2.5" /></>);
export const Moon = createIcon("Moon", <path d="M20 14.5A8.5 8.5 0 019.5 4 8.5 8.5 0 1020 14.5z" />);
export const MoreHorizontal = createIcon("MoreHorizontal", <>{dot(6, 12, 1.4)}{dot(12, 12, 1.4)}{dot(18, 12, 1.4)}</>);
export const MoveDown = createIcon("MoveDown", <path d="M12 3v18M8 17l4 4 4-4" />);
export const MoveUp = createIcon("MoveUp", <path d="M12 21V3M8 7l4-4 4 4" />);
export const MoveVertical = createIcon("MoveVertical", <path d="M12 3v18M8 7l4-4 4 4M8 17l4 4 4-4" />);
export const NotebookTabs = createIcon("NotebookTabs", <><rect x="4" y="3" width="14" height="18" rx="1" /><path d="M8 3v18M18 7h2.5M18 12h2.5M18 17h2.5" /></>);
export const Package = createIcon("Package", <path d="M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9M8 5.3l8 4.5" />);
export const PaintBucket = createIcon("PaintBucket", <path d="M5 13l7-7 7 7-6 6a1.4 1.4 0 01-2 0zM5 13h14M9 4l3 2M20 16s1.5 2 1.5 3a1.5 1.5 0 01-3 0c0-1 1.5-3 1.5-3z" />);
export const Palette = createIcon("Palette", <><path d="M12 3a9 9 0 000 18c1 0 1.5-.7 1.5-1.5 0-.5-.3-1-.3-1.5 0-.8.7-1.5 1.5-1.5H17a4 4 0 004-4c0-5-4-9.5-9-9.5z" />{dot(7.5, 11)}{dot(10, 7)}{dot(14.5, 7)}{dot(17, 10.5)}</>);
export const PanelsTopLeft = createIcon("PanelsTopLeft", <><rect x="3" y="3" width="18" height="18" rx="1" /><path d="M3 9h18M9 9v12" /></>);
export const Pause = createIcon("Pause", <path d="M9 5v14M15 5v14" />);
export const Pencil = createIcon("Pencil", <path d="M15 4.5l4.5 4.5L8.5 20H4v-4.5zM13 6.5l4.5 4.5" />);
export const Plane = createIcon("Plane", <path d="M21 4L3 11l7 3 3 7zM10 14l4-4" />);
export const Play = createIcon("Play", <path d="M7 5v14l11-7z" />);
export const Plug = createIcon("Plug", <path d="M9 3v5M15 3v5M6 8h12v3a6 6 0 01-12 0zM12 17v4" />);
export const Plus = createIcon("Plus", <path d="M12 5v14M5 12h14" />);
export const Power = createIcon("Power", <path d="M12 3v9M6.5 6.5a8 8 0 1011 0" />);
export const Radio = createIcon("Radio", <><circle cx="12" cy="12" r="2" /><path d="M8.5 8.5a5 5 0 000 7M15.5 8.5a5 5 0 010 7M5.5 5.5a9 9 0 000 13M18.5 5.5a9 9 0 010 13" /></>);
export const RadioTower = createIcon("RadioTower", <><circle cx="12" cy="9.5" r="2" /><path d="M12 11.5L8 21M12 11.5l4 9.5M9.6 17h4.8M7.8 5.3a6 6 0 000 8.4M16.2 5.3a6 6 0 010 8.4" /></>);
export const Redo2 = createIcon("Redo2", <path d="M15 4l5 5-5 5M20 9H9a5 5 0 000 10h3" />);
export const Undo2 = createIcon("Undo2", <path d="M9 4L4 9l5 5M4 9h11a5 5 0 010 10h-3" />);
export const RefreshCw = createIcon("RefreshCw", <path d="M20 11a8 8 0 00-14.5-4.5L4 8M4 4v4h4M4 13a8 8 0 0014.5 4.5L20 16M20 20v-4h-4" />);
export const Repeat2 = createIcon("Repeat2", <path d="M4 11V9a3 3 0 013-3h12M16 3l3 3-3 3M20 13v2a3 3 0 01-3 3H5M8 21l-3-3 3-3" />);
export const Rewind = createIcon("Rewind", <path d="M11 6l-7 6 7 6zM20 6l-7 6 7 6z" />);
export const RotateCcw = createIcon("RotateCcw", <path d="M4 4v5h5M4.6 9a8 8 0 11-.6 4" />);
export const Route = createIcon("Route", <><circle cx="6" cy="19" r="2" /><circle cx="18" cy="5" r="2" /><path d="M8 19h8a3 3 0 000-6H8a3 3 0 010-6h8" /></>);
export const Save = createIcon("Save", <path d="M5 4h11l4 4v11a1 1 0 01-1 1H5a1 1 0 01-1-1V5a1 1 0 011-1zM8 4v5h7V4M8 20v-6h8v6" />);
export const ScrollText = createIcon("ScrollText", <path d="M7 4h11a2 2 0 012 2v12a2 2 0 01-2 2H7a2 2 0 01-2-2V6a2 2 0 00-2 2v1h2M9 9h7M9 13h7M9 17h4" />);
export const Search = createIcon("Search", <><circle cx="10.5" cy="10.5" r="6.5" /><path d="M15.5 15.5L20 20" /></>);
export const Send = createIcon("Send", <path d="M21 3L10 14M21 3l-6.5 18-4.5-7-7-4.5z" />);
export const Server = createIcon("Server", server);
export const ServerCog = createIcon("ServerCog", <>{server}<circle cx="17" cy="16.5" r="1.6" /></>);
export const Settings = createIcon("Settings", <><circle cx="12" cy="12" r="3" /><circle cx="12" cy="12" r="6.8" /><path d="M12 2.5v2.7M12 18.8v2.7M2.5 12h2.7M18.8 12h2.7M5.3 5.3l1.9 1.9M16.8 16.8l1.9 1.9M5.3 18.7l1.9-1.9M16.8 7.2l1.9-1.9" /></>);
export const Settings2 = createIcon("Settings2", <><path d="M4 7h9M17 7h3M4 17h3M11 17h9" /><circle cx="15" cy="7" r="2" /><circle cx="9" cy="17" r="2" /></>);
export const ShieldAlert = createIcon("ShieldAlert", <>{shield}<path d="M12 8v5" />{dot(12, 16)}</>);
export const ShieldCheck = createIcon("ShieldCheck", <>{shield}<path d="M9 12l2 2 4-4" /></>);
export const ShieldOff = createIcon("ShieldOff", <>{shield}{slash}</>);
/** Position toolbar "Create limit order": an order line with a plus. */
export const LimitOrderPlus = createIcon("LimitOrderPlus", <path d="M3 14h9M17 9.5v9M12.5 14h9M3 9h5" />);
export const ShoppingBag = createIcon("ShoppingBag", <path d="M6 7h12l1 14H5zM9 10V6a3 3 0 016 0v4" />);
export const Shuffle = createIcon("Shuffle", <path d="M4 7h3a5 5 0 014 2l2 6a5 5 0 004 2h3M4 17h3a5 5 0 004-2M13 9a5 5 0 014-2h3M17 4l3 3-3 3M17 14l3 3-3 3" />);
export const SlidersHorizontal = createIcon("SlidersHorizontal", <><path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0" /><circle cx="16" cy="6" r="2" /><circle cx="10" cy="12" r="2" /><circle cx="18" cy="18" r="2" /></>);
export const Smartphone = createIcon("Smartphone", <><rect x="7" y="3" width="10" height="18" rx="2" /><path d="M11 18h2" /></>);
export const Smile = createIcon("Smile", <>{ring}<path d="M8.5 14.5c1.8 2 5.2 2 7 0" />{dot(9, 10)}{dot(15, 10)}</>);
export const Sparkles = createIcon("Sparkles", <path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z" />);
export const Star = createIcon("Star", star);
export const StarOff = createIcon("StarOff", <>{star}{slash}</>);
export const StepForward = createIcon("StepForward", <path d="M6 5l9 7-9 7zM18 5v14" />);
export const Sun = createIcon("Sun", <><circle cx="12" cy="12" r="4" /><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" /></>);
export const Target = createIcon("Target", <>{ring}<circle cx="12" cy="12" r="5" />{dot(12, 12, 1.5)}</>);
export const Trash2 = createIcon("Trash2", <path d="M4 7h16M9 7V4h6v3M6 7l1 13a1 1 0 001 1h8a1 1 0 001-1l1-13M10 11v6M14 11v6" />);
export const TrendingDown = createIcon("TrendingDown", <path d="M3 7l6 6 4-4 8 8M15 17h6v-6" />);
export const TrendingUp = createIcon("TrendingUp", <path d="M3 17l6-6 4 4 8-8M15 7h6v6" />);
export const Type = createIcon("Type", <path d="M5 6V4h14v2M12 4v16M9 20h6" />);
export const UserRound = createIcon("UserRound", <><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0116 0" /></>);
export const UtensilsCrossed = createIcon("UtensilsCrossed", <path d="M4 4l16 16M14 4l-3 3a2 2 0 000 3l1 1a2 2 0 003 0l3-3M20 4l-5 5M4 20l7-7" />);
export const Volume2 = createIcon("Volume2", <path d="M4 9h4l5-4v14l-5-4H4zM16 9a4 4 0 010 6M18.5 6.5a7.5 7.5 0 010 11" />);
export const WalletCards = createIcon("WalletCards", <><rect x="3" y="6" width="18" height="14" rx="2" /><path d="M3 10.5h18M16 15h2M6 6l10-3 1 3" /></>);
export const Wifi = createIcon("Wifi", <><path d="M2.5 9a14 14 0 0119 0M5.5 12.5a9.5 9.5 0 0113 0M8.5 16a5 5 0 017 0" />{dot(12, 19.5)}</>);
export const X = createIcon("X", <path d="M6 6l12 12M18 6L6 18" />);
export const XCircle = createIcon("XCircle", <>{ring}<path d="M9 9l6 6M15 9l-6 6" /></>);
export const Zap = createIcon("Zap", <path d="M13 3L4 14h7l-1 7 9-11h-7z" />);

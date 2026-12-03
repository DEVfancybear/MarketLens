/**
 * Fib Channel (TradingView): A-B is level 0, C starts level 1, and every
 * level is the A-B segment shifted by level * (C - A).
 */
import { registerTool } from "../ToolRegistry";
import { createFibPriceLevelPlugin } from "./fibRetracementFamily";

registerTool(createFibPriceLevelPlugin("fibChannel", "channel"));

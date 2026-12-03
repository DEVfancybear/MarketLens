/**
 * Trend-Based Fib Extension (TradingView): three clicks A, B, C; level price
 * = C + (B - A) * level, drawn between B.x and C.x. Two-point drawings (the
 * creation preview and older payloads) project from B across A-B.
 */
import { registerTool } from "../ToolRegistry";
import { createFibPriceLevelPlugin } from "./fibRetracementFamily";

registerTool(createFibPriceLevelPlugin("fibExtension", "extension"));

package pineruntime

import (
	"strings"
	"testing"
)

// The names of the Pine v6 reference (tradingview.com/pine-script-reference/v6,
// read 2026-12-22). A script may use any of them: the runtime either has it or
// says that it does not.
const pineReferenceFunctions = `alert alertcondition array.abs array.avg array.binary_search array.binary_search_leftmost
array.binary_search_rightmost array.clear array.concat array.copy array.covariance array.every array.fill array.first array.from array.get
array.includes array.indexof array.insert array.join array.last array.lastindexof array.max array.median array.min array.mode array.new_bool
array.new_box array.new_color array.new_float array.new_int array.new_label array.new_line array.new_linefill array.new_string array.new_table
array.new array.percentile_linear_interpolation array.percentile_nearest_rank array.percentrank array.pop array.push array.range array.remove
array.reverse array.set array.shift array.size array.slice array.some array.sort array.sort_indices array.standardize array.stdev array.sum
array.unshift array.variance barcolor bgcolor bool box box.copy box.delete box.get_bottom box.get_left box.get_right box.get_top box.new
box.set_bgcolor box.set_border_color box.set_border_style box.set_border_width box.set_bottom box.set_bottom_right_point box.set_extend
box.set_left box.set_lefttop box.set_right box.set_rightbottom box.set_text box.set_text_color box.set_text_font_family
box.set_text_formatting box.set_text_halign box.set_text_size box.set_text_valign box.set_text_wrap box.set_top box.set_top_left_point
box.set_xloc chart.point.from_index chart.point.from_time chart.point.now color color.b color.from_gradient color.g
color.new color.r color.rgb color.t dayofmonth dayofweek fill fixnan float footprint.buy_volume footprint.delta footprint.get_row_by_price
footprint.poc footprint.rows footprint.sell_volume footprint.total_volume footprint.vah footprint.val hline hour indicator input input.bool
input.color input.enum input.float input.int input.price input.session input.source input.string input.symbol input.text_area input.time
input.timeframe int label label.copy label.delete label.get_text label.get_x label.get_y label.new label.set_color label.set_point
label.set_size label.set_style label.set_text label.set_text_font_family label.set_text_formatting label.set_textalign label.set_textcolor
label.set_tooltip label.set_x label.set_xloc label.set_xy label.set_y label.set_yloc library line line.copy line.delete line.get_price
line.get_x1 line.get_x2 line.get_y1 line.get_y2 line.new line.set_color line.set_extend line.set_first_point line.set_second_point
line.set_style line.set_width line.set_x1 line.set_x2 line.set_xloc line.set_xy1 line.set_xy2 line.set_y1 line.set_y2 linefill
linefill.delete linefill.get_line1 linefill.get_line2 linefill.new linefill.set_color log.error log.info log.warning map.clear map.contains
map.copy map.get map.keys map.new map.put map.put_all map.remove map.size map.values math.abs math.acos math.asin math.atan math.avg math.ceil
math.cos math.exp math.floor math.log math.log10 math.max math.min math.pow math.random math.round math.round_to_mintick math.sign math.sin
math.sqrt math.sum math.tan math.todegrees math.toradians matrix.add_col matrix.add_row matrix.avg matrix.col matrix.columns matrix.concat
matrix.copy matrix.det matrix.diff matrix.eigenvalues matrix.eigenvectors matrix.elements_count matrix.fill matrix.get matrix.inv
matrix.is_antidiagonal matrix.is_antisymmetric matrix.is_binary matrix.is_diagonal matrix.is_identity matrix.is_square matrix.is_stochastic
matrix.is_symmetric matrix.is_triangular matrix.is_zero matrix.kron matrix.max matrix.median matrix.min matrix.mode matrix.mult matrix.new
matrix.pinv matrix.pow matrix.rank matrix.remove_col matrix.remove_row matrix.reshape matrix.reverse matrix.row matrix.rows matrix.set
matrix.sort matrix.submatrix matrix.sum matrix.swap_columns matrix.swap_rows matrix.trace matrix.transpose max_bars_back minute month na nz
plot plotarrow plotbar plotcandle plotchar plotshape polyline.delete polyline.new request.currency_rate request.dividends request.earnings
request.economic request.financial request.footprint request.quandl request.security request.security_lower_tf request.seed request.splits
runtime.error second str.contains str.endswith str.format str.format_time str.length str.lower str.match str.pos str.repeat str.replace
str.replace_all str.split str.startswith str.substring str.tonumber str.tostring str.trim str.upper strategy string syminfo.prefix
syminfo.ticker ta.alma ta.atr ta.barssince ta.bb ta.bbw ta.cci ta.change ta.cmo ta.cog ta.correlation ta.cross ta.crossover ta.crossunder
ta.cum ta.dev ta.dmi ta.ema ta.falling ta.highest ta.highestbars ta.hma ta.kc ta.kcw ta.linreg ta.lowest ta.lowestbars ta.macd ta.max
ta.median ta.mfi ta.min ta.mode ta.mom ta.percentile_linear_interpolation ta.percentile_nearest_rank ta.percentrank ta.pivot_point_levels
ta.pivothigh ta.pivotlow ta.range ta.rci ta.rising ta.rma ta.roc ta.rsi ta.sar ta.sma ta.stdev ta.stoch ta.supertrend ta.swma ta.tr ta.tsi
ta.valuewhen ta.variance ta.vwap ta.vwma ta.wma ta.wpr table table.cell table.cell_set_bgcolor table.cell_set_height table.cell_set_text
table.cell_set_text_color table.cell_set_text_font_family table.cell_set_text_formatting table.cell_set_text_halign table.cell_set_text_size
table.cell_set_text_valign table.cell_set_tooltip table.cell_set_width table.clear table.delete table.merge_cells table.new table.set_bgcolor
table.set_border_color table.set_border_width table.set_frame_color table.set_frame_width table.set_position tile.chart tile.chart.clear
tile.chart.length tile.chart.plot tile.chart.plot.reset tile.chart.plot.set_y tile.chart.push_x tile.table tile.table.cell tile.table.clear
tile.table.header_cell time time_close timeframe.change timeframe.from_seconds timeframe.in_seconds timestamp volume_row.buy_volume
volume_row.delta volume_row.down_price volume_row.has_buy_imbalance volume_row.has_sell_imbalance volume_row.sell_volume
volume_row.total_volume volume_row.up_price weekofyear year`

const pineReferenceNames = `aggressor_side ask bar_index barstate.isconfirmed barstate.isfirst barstate.ishistory barstate.islast
barstate.islastconfirmedhistory barstate.isnew barstate.isrealtime bid box.all chart.bg_color chart.fg_color chart.is_heikinashi
chart.is_kagi chart.is_linebreak chart.is_pnf chart.is_range chart.is_renko chart.is_standard chart.left_visible_bar_time
chart.right_visible_bar_time close dayofmonth dayofweek dividends.future_amount dividends.future_ex_date dividends.future_pay_date
earnings.future_eps earnings.future_period_end_time earnings.future_revenue earnings.future_time high hl2 hlc3 hlcc4 hour label.all
last_bar_index last_bar_time line.all linefill.all low minute month na ohlc4 open polyline.all runtime.calculation.mode second
session.isfirstbar session.isfirstbar_regular session.islastbar session.islastbar_regular session.ismarket session.ispostmarket
session.ispremarket syminfo.basecurrency syminfo.country syminfo.currency syminfo.current_contract syminfo.description syminfo.employees
syminfo.expiration_date syminfo.industry syminfo.isin syminfo.main_tickerid syminfo.mincontract syminfo.minmove syminfo.mintick
syminfo.pointvalue syminfo.prefix syminfo.pricescale syminfo.recommendations_buy syminfo.recommendations_buy_strong
syminfo.recommendations_date syminfo.recommendations_hold syminfo.recommendations_sell syminfo.recommendations_sell_strong
syminfo.recommendations_total syminfo.root syminfo.sector syminfo.session syminfo.shareholders syminfo.shares_outstanding_float
syminfo.shares_outstanding_total syminfo.target_price_average syminfo.target_price_date syminfo.target_price_estimates
syminfo.target_price_high syminfo.target_price_low syminfo.target_price_median syminfo.ticker syminfo.tickerid syminfo.timezone syminfo.type
syminfo.volumetype ta.accdist ta.iii ta.nvi ta.obv ta.pvi ta.pvt ta.tr ta.vwap ta.wad ta.wvad table.all time time_close time_tradingday
timeframe.isdaily timeframe.isdwm timeframe.isintraday timeframe.isminutes timeframe.ismonthly timeframe.isseconds timeframe.isticks
timeframe.isweekly timeframe.main_period timeframe.multiplier timeframe.period timenow volume weekofyear year adjustment.dividends
adjustment.none adjustment.splits aggressor.buy aggressor.sell alert.freq_all alert.freq_once_per_bar alert.freq_once_per_bar_close
backadjustment.inherit backadjustment.off backadjustment.on barmerge.gaps_off barmerge.gaps_on barmerge.lookahead_off barmerge.lookahead_on
color.aqua color.black color.blue color.fuchsia color.gray color.green color.lime color.maroon color.navy color.olive color.orange
color.purple color.red color.silver color.teal color.white color.yellow currency.AED currency.BTC currency.EUR currency.NONE currency.USD
currency.USDT currency.VND currency.ZAR dayofweek.friday dayofweek.monday dayofweek.saturday dayofweek.sunday dayofweek.thursday
dayofweek.tuesday dayofweek.wednesday display.all display.data_window display.none display.pane display.pine_screener display.price_scale
display.status_line dividends.gross dividends.net earnings.actual earnings.estimate earnings.standardized extend.both extend.left
extend.none extend.right false font.family_default font.family_monospace format.inherit format.mintick format.percent format.price
format.volume hline.style_dashed hline.style_dotted hline.style_solid label.style_arrowdown label.style_arrowup label.style_circle
label.style_cross label.style_diamond label.style_flag label.style_label_center label.style_label_down label.style_label_left
label.style_label_lower_left label.style_label_lower_right label.style_label_right label.style_label_up label.style_label_upper_left
label.style_label_upper_right label.style_none label.style_square label.style_text_outline label.style_triangledown label.style_triangleup
label.style_xcross line.style_arrow_both line.style_arrow_left line.style_arrow_right line.style_dashed line.style_dotted line.style_solid
location.abovebar location.absolute location.belowbar location.bottom location.top math.e math.phi math.pi math.rphi order.ascending
order.descending plot.linestyle_dashed plot.linestyle_dotted plot.linestyle_solid plot.style_area plot.style_areabr plot.style_circles
plot.style_columns plot.style_cross plot.style_histogram plot.style_line plot.style_linebr plot.style_stepline
plot.style_stepline_diamond plot.style_steplinebr position.bottom_center position.bottom_left position.bottom_right position.middle_center
position.middle_left position.middle_right position.top_center position.top_left position.top_right runtime.calculation.mode.alert
runtime.calculation.mode.chart scale.left scale.none scale.right session.extended session.regular settlement_as_close.inherit
settlement_as_close.off settlement_as_close.on shape.arrowdown shape.arrowup shape.circle shape.cross shape.diamond shape.flag
shape.labeldown shape.labelup shape.square shape.triangledown shape.triangleup shape.xcross size.auto size.huge size.large size.normal
size.small size.tiny splits.denominator splits.numerator text.align_bottom text.align_center text.align_left text.align_right
text.align_top text.format_bold text.format_italic text.format_none text.wrap_auto text.wrap_none true xloc.bar_index xloc.bar_time
yloc.abovebar yloc.belowbar yloc.price`

func TestPineReferenceFunctionsAreKnown(t *testing.T) {
	for _, name := range strings.Fields(pineReferenceFunctions) {
		if pineBuiltins[name] == nil && unsupportedPineCall(name) == "" {
			t.Errorf("%s() is neither supported nor reported as unsupported", name)
		}
	}
}

func TestPineReferenceNamesAreKnown(t *testing.T) {
	for _, name := range strings.Fields(pineReferenceNames) {
		if _, constant := pineConstant(name); !constant && pineVariables[name] == nil {
			t.Errorf("%s is unknown", name)
		}
	}
}

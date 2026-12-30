// Tree-shaken ECharts: only the series and components the chart builders use.
import * as echarts from 'echarts/core'
import { BarChart, LineChart, ScatterChart, RadarChart, FunnelChart, SankeyChart, SunburstChart, GraphChart, HeatmapChart } from 'echarts/charts'
import { GridComponent, TooltipComponent, LegendComponent, RadarComponent, MarkLineComponent, GraphicComponent, VisualMapComponent, TitleComponent } from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'

echarts.use([BarChart, LineChart, ScatterChart, RadarChart, FunnelChart, SankeyChart, SunburstChart, GraphChart, HeatmapChart, GridComponent, TooltipComponent, LegendComponent, RadarComponent, MarkLineComponent, GraphicComponent, VisualMapComponent, TitleComponent, CanvasRenderer])

export { echarts }

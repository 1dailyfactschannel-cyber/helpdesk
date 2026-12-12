import { useMemo, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  CheckCircle2,
  Clock3,
  Download,
  Gauge,
  Headphones,
  MessageSquareText,
  PhoneMissed,
  Smile,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ChannelIcon, downloadFile, cx } from '../components/Common';

const periodData = {
  7: {
    labels: ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'],
    incoming: [142, 168, 155, 191, 204, 176, 148],
    resolved: [128, 151, 149, 172, 188, 165, 139],
    metrics: ['4 мин 12 сек', '2 ч 48 мин', '92,4%', '4,8'],
    total: '1 284',
  },
  30: {
    labels: ['1 нед', '2 нед', '3 нед', '4 нед', 'Сегодня'],
    incoming: [1040, 1190, 1275, 1360, 977],
    resolved: [968, 1108, 1184, 1266, 904],
    metrics: ['4 мин 38 сек', '3 ч 06 мин', '91,7%', '4,7'],
    total: '5 842',
  },
  90: {
    labels: ['Сен', 'Окт', 'Ноя', 'Дек'],
    incoming: [3920, 4310, 4750, 4510],
    resolved: [3610, 3990, 4380, 4170],
    metrics: ['5 мин 03 сек', '3 ч 24 мин', '89,9%', '4,6'],
    total: '17 490',
  },
};

const channelBase = [
  { channel: 'Telegram', value: 438, solved: 402 },
  { channel: 'MAX', value: 326, solved: 298 },
  { channel: 'Email', value: 244, solved: 218 },
  { channel: 'Телефония', value: 186, solved: 164 },
  { channel: 'Форма', value: 90, solved: 82 },
];

export function Analytics({ showToast }: { showToast: (title: string, description?: string) => void }) {
  const [period, setPeriod] = useState<7 | 30 | 90>(7);
  const data = periodData[period];
  const multiplier = period === 7 ? 1 : period === 30 ? 4.3 : 12.8;
  const chartData = useMemo(() => data.labels.map((label, index) => ({ label, incoming: data.incoming[index], resolved: data.resolved[index] })), [data]);
  const channels = channelBase.map((item) => ({ ...item, value: Math.round(item.value * multiplier), solved: Math.round(item.solved * multiplier) }));

  const exportReport = () => {
    const rows = ['Канал;Поступило;Решено', ...channels.map((item) => `${item.channel};${item.value};${item.solved}`)];
    downloadFile(`helpdesk-report-${period}-days.csv`, `\uFEFF${rows.join('\n')}`, 'text/csv;charset=utf-8');
    showToast('Отчёт выгружен', `CSV · ${period} дней`);
  };

  return (
    <div className="analytics-view view-container">
      <header className="view-header">
        <div>
          <div className="view-kicker"><BarChart3 size={16} /> Контроль качества</div>
          <h1>Аналитика поддержки</h1>
          <p>Скорость, нагрузка, SLA и клиентский опыт по всем каналам</p>
        </div>
        <div className="view-actions">
          <div className="period-switch" aria-label="Период отчёта">{([7, 30, 90] as const).map((value) => <button type="button" key={value} className={period === value ? 'is-active' : ''} onClick={() => setPeriod(value)}>{value} дней</button>)}</div>
          <button type="button" className="button button-secondary" onClick={exportReport}><Download size={17} />Выгрузить CSV</button>
        </div>
      </header>

      <div className="metrics-grid">
        <MetricCard icon={Clock3} label="Первый ответ" value={data.metrics[0]} trend="−12%" positive detail="к прошлому периоду" />
        <MetricCard icon={CheckCircle2} label="Время решения" value={data.metrics[1]} trend="−8%" positive detail="к прошлому периоду" />
        <MetricCard icon={Gauge} label="Соблюдение SLA" value={data.metrics[2]} trend="+1,6 п.п." positive detail="цель — 90%" />
        <MetricCard icon={Smile} label="CSAT" value={data.metrics[3]} trend="+0,2" positive detail="386 оценок" />
      </div>

      <div className="analytics-main-grid">
        <section className="chart-panel volume-chart-panel">
          <div className="chart-heading"><div><h2>Динамика обращений</h2><p>{data.total} заявок за выбранный период</p></div><div className="chart-legend"><span><i className="legend-incoming" />Поступило</span><span><i className="legend-resolved" />Решено</span></div></div>
          <div className="chart-wrap" aria-label="График поступивших и решённых заявок">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chartData} margin={{ top: 16, right: 10, left: -20, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke="#e7edf3" strokeDasharray="3 5" />
                <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fill: '#667587', fontSize: 12 }} dy={8} />
                <YAxis tickLine={false} axisLine={false} tick={{ fill: '#667587', fontSize: 12 }} />
                <Tooltip contentStyle={{ border: '1px solid #dce5ed', borderRadius: 10, boxShadow: '0 12px 30px rgba(30,48,66,.10)', fontFamily: 'Onest Variable' }} labelStyle={{ color: '#182535', fontWeight: 600 }} />
                <Area type="monotone" dataKey="incoming" name="Поступило" stroke="#0064e6" strokeWidth={2.2} fill="#0064e6" fillOpacity={0.09} activeDot={{ r: 5, strokeWidth: 3, stroke: '#ffffff' }} />
                <Area type="monotone" dataKey="resolved" name="Решено" stroke="#2f7f79" strokeWidth={2} fill="#2f7f79" fillOpacity={0.05} activeDot={{ r: 4, strokeWidth: 2, stroke: '#ffffff' }} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </section>
        <section className="chart-panel channel-chart-panel">
          <div className="chart-heading"><div><h2>Нагрузка по каналам</h2><p>Поступило и решено за период</p></div><MessageSquareText size={19} /></div>
          <div className="chart-wrap small-chart">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={channels} layout="vertical" margin={{ top: 0, right: 12, left: 8, bottom: 0 }}>
                <CartesianGrid horizontal={false} stroke="#e7edf3" strokeDasharray="3 5" />
                <XAxis type="number" hide />
                <YAxis type="category" dataKey="channel" tickLine={false} axisLine={false} width={82} tick={{ fill: '#3c4c5d', fontSize: 12 }} />
                <Tooltip cursor={{ fill: '#f3f7fa' }} contentStyle={{ border: '1px solid #dce5ed', borderRadius: 10, fontFamily: 'Onest Variable' }} />
                <Bar dataKey="value" name="Поступило" fill="#0064e6" radius={[0, 4, 4, 0]} barSize={10} />
                <Bar dataKey="solved" name="Решено" fill="#75a9a4" radius={[0, 4, 4, 0]} barSize={10} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="channel-summary"><span><ChannelIcon channel="Телефония" label /></span><div><strong>3,1%</strong><small>пропущенных звонков</small></div><PhoneMissed size={18} /></div>
        </section>
      </div>

      <section className="team-panel">
        <div className="chart-heading"><div><h2>Команда первой линии</h2><p>Показатели операторов с учётом качества и повторных обращений</p></div><span className="online-label"><span className="live-dot" />18 операторов онлайн</span></div>
        <div className="team-table">
          <div className="team-table-head"><span>Оператор</span><span>Активные</span><span>Первый ответ</span><span>SLA</span><span>CSAT</span><span>Нагрузка</span></div>
          {[
            ['Алексей Морозов', 'АМ', '8', '3 мин 42 сек', '96,2%', '4,9', '72%'],
            ['Мария Крылова', 'МК', '11', '4 мин 08 сек', '93,8%', '4,8', '84%'],
            ['Илья Виноградов', 'ИВ', '6', '4 мин 51 сек', '91,5%', '4,7', '58%'],
            ['Софья Никитина', 'СН', '9', '5 мин 10 сек', '90,7%', '4,8', '78%'],
          ].map(([name, initials, active, response, sla, csat, load]) => (
            <div className="team-row" key={name}><div><span className="avatar avatar-sm">{initials}</span><strong>{name}</strong></div><span>{active}</span><span>{response}</span><span>{sla}</span><span>{csat}</span><div className="load-cell"><span><i style={{ width: load }} /></span><small>{load}</small></div></div>
          ))}
        </div>
      </section>
      <div className="analytics-note"><Headphones size={16} /><span>Демонстрационные данные. Метрики сегментируются по каналу, команде, приоритету и клиентскому сегменту.</span><ArrowUpRight size={15} /></div>
    </div>
  );
}

function MetricCard({ icon: Icon, label, value, trend, positive, detail }: { icon: typeof Clock3; label: string; value: string; trend: string; positive?: boolean; detail: string }) {
  return (
    <section className="metric-card">
      <div className="metric-label"><Icon size={17} /><span>{label}</span></div>
      <div className="metric-value">{value}</div>
      <div className="metric-foot"><span className={cx('metric-trend', positive && 'is-positive')}>{positive ? <ArrowDownRight size={14} /> : <ArrowUpRight size={14} />}{trend}</span><span>{detail}</span></div>
    </section>
  );
}

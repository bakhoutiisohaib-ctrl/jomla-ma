import { fireEvent, render, screen } from '@testing-library/react';
import { LanguageProvider } from '../../../i18n/LanguageContext';
import { nowLocal, waitedDays } from './moroccoTime';
import { compare, profitReview } from './officeInsights';
import ActivityReport from './ActivityReport';

const asOf = new Date('2026-12-13T09:00:00.250Z');
const sale = (date,total,cost = 0) => ({
  id:date, date, total, kind:'sale', source:'counter', lines:[{productId:'p',quantity:1,cost}]
});

test.each([
  ['2026-09-20T00:59:59Z','2026-09-20','01:59'],
  ['2026-09-20T01:00:00Z','2026-09-20','01:00'],
  ['2026-08-12T23:15:00Z','2026-08-13','00:15'],
  ['2026-12-12T23:15:00Z','2026-12-12','23:15'],
  ['2026-12-13T00:00:00Z','2026-12-13','00:00']
])('Moroccan civil time at %s', (date,day,time) => {
  expect(nowLocal(new Date(date))).toEqual({day,time});
});

test('waiting counts complete days, not midnight crossings or future dates', () => {
  const date = '2026-12-19T23:59:21Z';
  expect(waitedDays(date,new Date('2026-12-20T00:00:17Z'))).toBe(0);
  expect(waitedDays(date,new Date('2026-12-20T23:59:20Z'))).toBe(0);
  expect(waitedDays(date,new Date('2026-12-20T23:59:21Z'))).toBe(1);
  expect(waitedDays(date,asOf)).toBe(0);
  expect(waitedDays('bad',asOf)).toBe(0);
});

test.each([[1,'2026-12-12','اليوم'],[7,'2026-12-06','7 أيام'],[30,'2026-11-13','30 يوم']])(
  'equal last-day cutoffs for %i days, including the expense and return journals',(days,last,label) => {
    const current = sale('2026-12-13T08:00:00Z',10000);
    const later = sale(last+'T16:00:00Z',20000);
    const book = { documents:[current,later], journal:[], products:[] };
    const [a,b] = compare(book,days,asOf);
    expect([a.sales,b.sales]).toEqual([10000,0]);
    expect(profitReview(a,b)).toBeNull();
    jest.useFakeTimers();
    try {
      jest.setSystemTime(asOf);
      render(<LanguageProvider><ActivityReport book={book} requests={[]} loaded={{rfq:true}} open={jest.fn()}/></LanguageProvider>);
      fireEvent.click(screen.getByRole('button',{name:label}));
      expect(screen.queryByText(/نقصت المبيعات الصافية/)).not.toBeInTheDocument();
      expect(screen.getByText('09:00')).toBeInTheDocument();
      jest.setSystemTime(new Date('2026-12-13T16:00:00Z'));
      fireEvent.focus(window);
      expect(screen.getByText(/نقصت المبيعات الصافية/)).toHaveTextContent('100');
    } finally { jest.useRealTimers(); }
    const prior = sale(last+'T09:00:00.250Z',12000,3000);
    const after = last+'T09:00:00.251Z';
    const full = compare({ documents:[current,prior,sale(after,50000),sale('2026-12-13T18:00:00Z',70000)],
      journal:[{kind:'expense',date:last+'T09:00:00Z',value:200},{kind:'expense',date:after,value:900},
        {kind:'return',date:after,saleId:prior.id,productId:'p',restock:true,quantity:1,value:1000}] },days,asOf);
    expect(full[0].sales).toBe(10000);
    expect(full[1]).toMatchObject({sales:12000,expenses:200,cost:3000,profit:8800});
  }
);

test('full earlier days, including evening sales, are kept in both periods', () => {
  const book = {documents:[sale('2026-12-07T23:59:59Z',6000),sale('2026-11-30T22:00:00Z',5000),
    sale('2026-11-29T23:59:59Z',7000)],journal:[]};
  expect(compare(book,7,asOf).map(p=>p.sales)).toEqual([6000,5000]);
});

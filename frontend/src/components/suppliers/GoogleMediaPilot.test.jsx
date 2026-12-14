import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { apiRequest } from '../../api/config';
import { setSession, clearSession } from '../../api/session';
import { waitForJob } from '../../api/jobs';
import { LanguageProvider } from '../../i18n/LanguageContext';
import ProductPhotos from './ProductPhotos';

jest.mock('../../api/config', () => ({ apiRequest: jest.fn(), API: '/api' }));
jest.mock('../../api/jobs', () => ({ waitForJob: jest.fn() }));
jest.mock('../common/ProtectedImage', () => ({
  __esModule: true, default: () => null, MEDIA_REFRESH_MS: 12000, MEDIA_REVALIDATE_MS: 15000
}));

const route = '/product-ai/google-media';
const images = ['front', 'side', 'details', 'pack'].map(name => '/uploads/' + name + '.png');
const job = { id: 'a'.repeat(24), type: 'google_product_preview', status: 'pending' };
const feature = process.env.REACT_APP_GOOGLE_MEDIA_PILOT;
const original = { fetch: global.fetch, create: URL.createObjectURL, revoke: URL.revokeObjectURL };
function editor(urls = images) {
  const items = urls.map(url => ({ url, id: url }));
  return <LanguageProvider><ProductPhotos photos={{ items, setActive: jest.fn() }} source="owned" license=""/></LanguageProvider>;
}
const trial = 'تجربة التوليد مع Google';
const confirm = 'تأكيد الإرسال إلى Google';
const choose = async (name = 'صورة بخلفية بسيطة') => {
  fireEvent.click(await screen.findByText(trial));
  fireEvent.click(screen.getByRole('button', { name }));
};
const submit = () => fireEvent.click(screen.getByRole('button', { name: confirm }));
const binary = type => ({ ok: true, status: 200, blob: async () => new Blob(['synthetic'], { type }) });

beforeEach(() => {
  localStorage.clear();
  setSession('owner');
  process.env.REACT_APP_GOOGLE_MEDIA_PILOT = 'true';
  apiRequest.mockReset().mockResolvedValue({ available: true });
  waitForJob.mockReset();
  global.fetch = jest.fn();
  URL.createObjectURL = jest.fn(() => 'blob:temporary');
  URL.revokeObjectURL = jest.fn();
});
afterEach(() => {
  if (feature === undefined) delete process.env.REACT_APP_GOOGLE_MEDIA_PILOT;
  else process.env.REACT_APP_GOOGLE_MEDIA_PILOT = feature;
  global.fetch = original.fetch;
  URL.createObjectURL = original.create;
  URL.revokeObjectURL = original.revoke;
});

test('default build and incomplete galleries produce no trial requests or extra controls', () => {
  delete process.env.REACT_APP_GOOGLE_MEDIA_PILOT;
  const page = render(editor());
  expect(screen.queryByText(trial)).toBeNull();
  process.env.REACT_APP_GOOGLE_MEDIA_PILOT = 'true';
  page.rerender(editor(images.slice(0, 2)));
  page.rerender(editor([images[0], images[1], images[1]]));
  expect(apiRequest).not.toHaveBeenCalled();
  expect(global.fetch).not.toHaveBeenCalled();
});

test('server unavailability leaves ordinary photo tools intact', async () => {
  apiRequest.mockRejectedValueOnce(new Error('disabled'));
  await act(async () => { render(editor()); });
  expect(screen.queryByText(trial)).toBeNull();
  expect(screen.getByText('اختيار صور')).toBeInTheDocument();
  expect(global.fetch).not.toHaveBeenCalled();
});

test('back and changing the cover invalidate the pending choice before consent', async () => {
  const page = render(editor());
  await choose();
  expect(screen.getByText(/رصيد المنصة/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'رجوع' }));
  expect(screen.queryByText(confirm)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'فيديو 5 ثوانٍ' }));
  page.rerender(editor([...images].reverse()));
  await screen.findByText(trial);
  expect(screen.queryByText(confirm)).toBeNull();
  expect(apiRequest.mock.calls.every(([url, opts]) => url === route && !opts.method)).toBe(true);
  expect(waitForJob).not.toHaveBeenCalled();
});

test.each([['image', 'صورة بخلفية بسيطة', 'image/png', 'png'], ['video', 'فيديو 5 ثوانٍ', 'video/mp4', 'mp4']])(
  'only the chosen %s request is sent once, output stays private and expires from the page on sign out',
  async (kind, name, mime, extension) => {
    apiRequest.mockResolvedValueOnce({ available: true }).mockResolvedValueOnce({ job });
    waitForJob.mockResolvedValueOnce({ kind, requiresSupplierReview: true });
    global.fetch.mockResolvedValueOnce(binary(mime));
    render(editor());
    await choose(name);
    expect(apiRequest).toHaveBeenCalledTimes(1);
    submit();
    expect(await screen.findByText('تحميل المعاينة')).toHaveAttribute('download', 'product-preview.' + extension);
    expect(apiRequest).toHaveBeenCalledTimes(2);
    expect(apiRequest.mock.calls[1]).toEqual([route, expect.objectContaining({
      method: 'POST', token: 'owner', body: { images: images.slice(0, 3), kind, googleConsent: true, hasImageRights: true }
    })]);
    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(global.fetch).toHaveBeenCalledWith('/api' + route + '/' + job.id, expect.objectContaining({
      cache: 'no-store', redirect: 'error', headers: { Authorization: 'Bearer owner' }
    }));
    expect(screen.getAllByRole('button', { name: /^عرض الصورة/ })).toHaveLength(4);
    act(() => clearSession());
    expect(screen.queryByText('تحميل المعاينة')).toBeNull();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:temporary');
  }
);

test('late result after account change is ignored and polling is aborted', async () => {
  let resolve;
  apiRequest.mockResolvedValueOnce({ available: true }).mockResolvedValueOnce({ job });
  waitForJob.mockReturnValueOnce(new Promise(done => { resolve = done; }));
  render(editor());
  await choose();
  submit();
  await waitFor(() => expect(waitForJob).toHaveBeenCalledTimes(1));
  act(() => setSession('another'));
  expect(waitForJob.mock.calls[0][1].signal.aborted).toBe(true);
  await act(async () => resolve({ kind: 'image', requiresSupplierReview: true }));
  expect(global.fetch).not.toHaveBeenCalled();
  expect(screen.queryByText(trial)).toBeNull();
});

test('a different selection after the attempt gets a notice without an automatic retry', async () => {
  apiRequest.mockResolvedValueOnce({ available: true }).mockRejectedValueOnce({ status: 409 });
  render(editor());
  await choose();
  submit();
  expect(await screen.findByRole('alert')).toHaveTextContent('سبق استعملتي');
  expect(apiRequest).toHaveBeenCalledTimes(2);
  expect(waitForJob).not.toHaveBeenCalled();
  expect(global.fetch).not.toHaveBeenCalled();
});

test('unexpected response type is never made into a preview', async () => {
  apiRequest.mockResolvedValueOnce({ available: true }).mockResolvedValueOnce({ job });
  waitForJob.mockResolvedValueOnce({ kind: 'image', requiresSupplierReview: true });
  global.fetch.mockResolvedValueOnce(binary('text/html'));
  render(editor());
  await choose();
  submit();
  expect(await screen.findByRole('alert')).toBeInTheDocument();
  expect(URL.createObjectURL).not.toHaveBeenCalled();
});

test('permission renewal makes a HEAD check, then discards the clip on denial', async () => {
  jest.useFakeTimers();
  try {
    apiRequest.mockResolvedValueOnce({ available: true }).mockResolvedValueOnce({ job });
    waitForJob.mockResolvedValueOnce({ kind: 'video', requiresSupplierReview: true });
    global.fetch.mockResolvedValueOnce(binary('video/mp4')).mockResolvedValueOnce({ ok: false, status: 403 });
    render(editor());
    await choose('فيديو 5 ثوانٍ');
    submit();
    await screen.findByText('تحميل المعاينة');
    await act(async () => { jest.advanceTimersByTime(12000); });
    expect(global.fetch.mock.calls[1][1].method).toBe('HEAD');
    expect(screen.queryByText('تحميل المعاينة')).toBeNull();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:temporary');
  } finally { jest.useRealTimers(); }
});

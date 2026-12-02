import {render,screen,fireEvent} from '@testing-library/react';
import AtlasDialog from './AtlasDialog';
import {LanguageProvider} from '../../i18n/LanguageContext';

test('Tab cycles inside the dialog, Escape closes and focus returns to the trigger',()=>{
  const trigger=document.createElement('button');document.body.appendChild(trigger);trigger.focus();
  const rect=jest.spyOn(HTMLElement.prototype,'getClientRects').mockReturnValue([{}]);
  const close=jest.fn();const view=render(<LanguageProvider><AtlasDialog title="اختبار" onClose={close}><input aria-label="رسالة"/><button>آخر إجراء</button></AtlasDialog></LanguageProvider>);
  const first=screen.getByRole('button',{name:'إغلاق'}), last=screen.getByRole('button',{name:'آخر إجراء'});
  expect(first).toHaveFocus();last.focus();fireEvent.keyDown(document,{key:'Tab'});expect(first).toHaveFocus();
  fireEvent.keyDown(document,{key:'Tab',shiftKey:true});expect(last).toHaveFocus();fireEvent.keyDown(document,{key:'Escape'});expect(close).toHaveBeenCalledTimes(1);
  view.unmount();expect(trigger).toHaveFocus();trigger.remove();rect.mockRestore();
});

test('an in-flight action disables close and Escape cannot discard it',()=>{
  const close=jest.fn();render(<LanguageProvider><AtlasDialog title="اختبار" busy onClose={close}>انتظار</AtlasDialog></LanguageProvider>);
  expect(screen.getByRole('button',{name:'إغلاق'})).toBeDisabled();fireEvent.keyDown(document,{key:'Escape'});expect(close).not.toHaveBeenCalled();
});

test('reference close icon retains an accessible name and busy protection',()=>{
  const close=jest.fn();
  const view=render(<LanguageProvider><AtlasDialog title="Directory" closeIcon busy onClose={close}>Content</AtlasDialog></LanguageProvider>);
  const button=screen.getByRole('button',{name:'إغلاق'});
  expect(button).toBeDisabled();
  expect(button.querySelector('[aria-hidden="true"]')).toHaveTextContent('×');
  fireEvent.keyDown(document,{key:'Escape'});
  expect(close).not.toHaveBeenCalled();
  view.rerender(<LanguageProvider><AtlasDialog title="Directory" closeIcon onClose={close}>Content</AtlasDialog></LanguageProvider>);
  fireEvent.click(screen.getByRole('button',{name:'إغلاق'}));
  expect(close).toHaveBeenCalledTimes(1);
});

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

test('planned-app outside dismissal is scoped and never discards a busy action',()=>{
  const close=jest.fn();
  const view=render(<LanguageProvider><AtlasDialog title="App" variant="app-coming" onClose={close}>Information</AtlasDialog></LanguageProvider>);
  const dialog=screen.getByRole('dialog');
  expect(dialog).toHaveClass('atlas-app-coming-dialog');
  fireEvent.click(dialog);expect(close).not.toHaveBeenCalled();
  fireEvent.click(dialog.parentElement);expect(close).toHaveBeenCalledTimes(1);
  view.rerender(<LanguageProvider><AtlasDialog title="App" variant="app-coming" busy onClose={close}>Information</AtlasDialog></LanguageProvider>);
  fireEvent.click(screen.getByRole('dialog').parentElement);expect(close).toHaveBeenCalledTimes(1);
  view.rerender(<LanguageProvider><AtlasDialog title="Trade" onClose={close}>Information</AtlasDialog></LanguageProvider>);
  expect(screen.getByRole('dialog')).not.toHaveClass('atlas-app-coming-dialog');
  fireEvent.click(screen.getByRole('dialog').parentElement);expect(close).toHaveBeenCalledTimes(1);
});
test('planned-app preserves a present scrollbar gutter and restores it on close',()=>{
  // jsdom does not implement scrollbar-gutter. Model that single CSS property;
  // actual geometry and native scrolling are checked separately in Chrome.
  const root=document.documentElement, style=root.style;
  const size=jest.spyOn(root,'clientWidth','get').mockReturnValue(window.innerWidth-15);
  let gutter='auto';
  const computed=window.getComputedStyle.bind(window);
  const computedSpy=jest.spyOn(window,'getComputedStyle').mockImplementation((element,...args)=>element===root?{scrollbarGutter:gutter}:computed(element,...args));
  const set=style.setProperty.bind(style), get=style.getPropertyValue.bind(style);
  const setSpy=jest.spyOn(style,'setProperty').mockImplementation((name,value,priority)=>name==='scrollbar-gutter'?void(gutter=value):set(name,value,priority));
  const getSpy=jest.spyOn(style,'getPropertyValue').mockImplementation(name=>name==='scrollbar-gutter'?gutter:get(name));
  try{
    const view=render(<LanguageProvider><AtlasDialog title="App" variant="app-coming" onClose={()=>{}}>Information</AtlasDialog></LanguageProvider>);
    expect(gutter).toBe('stable');
    expect(document.body.style.overflow).toBe('hidden');
    view.unmount();
    expect(gutter).toBe('auto');
    expect(document.body.style.overflow).not.toBe('hidden');
    const trade=render(<LanguageProvider><AtlasDialog title="Trade" onClose={()=>{}}>Information</AtlasDialog></LanguageProvider>);
    expect(gutter).toBe('auto');trade.unmount();
  }finally{getSpy.mockRestore();setSpy.mockRestore();computedSpy.mockRestore();size.mockRestore()}
});

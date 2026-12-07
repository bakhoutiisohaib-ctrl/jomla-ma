import {act,fireEvent,render,screen,within} from '@testing-library/react';
import VoiceSearchControl from './components/common/VoiceSearchControl';
import {LanguageProvider} from './i18n/LanguageContext';

let instances;
class Recognition {
 constructor(){instances.push(this);this.start=jest.fn();this.abort=jest.fn();}
}
const renderControl=(onUse=jest.fn())=>render(<LanguageProvider><VoiceSearchControl onUse={onUse}/></LanguageProvider>);
const open=()=>{fireEvent.click(screen.getByRole('button',{name:'Voice search'}));return screen.getByRole('dialog',{name:'Voice search'});};
const start=()=>fireEvent.click(screen.getByRole('button',{name:'Start listening'}));
const text=()=>screen.getByRole('textbox',{name:'Search text'});
const result=(r,value)=>act(()=>r.onresult({resultIndex:0,results:[Object.assign([{transcript:value}],{isFinal:true})]}));
beforeEach(()=>{localStorage.clear();localStorage.setItem('jomla_lang','en');instances=[];window.SpeechRecognition=Recognition;delete window.webkitSpeechRecognition;});
afterEach(()=>{delete window.SpeechRecognition;delete window.webkitSpeechRecognition; jest.useRealTimers();});
test('requires explicit start, final text is editable and only explicit use returns text',()=>{
 const use=jest.fn();renderControl(use);const dialog=open();
 expect(instances).toHaveLength(0);expect(within(dialog).getByText(/external service/)).toBeInTheDocument();
 start();const r=instances[0];expect(r.lang).toBe('en-US');expect(r.start).toHaveBeenCalledTimes(1);expect(text()).toBeDisabled();
 result(r,'  wholesale shoes  ');expect(r.abort).toHaveBeenCalled();expect(text()).toHaveValue('wholesale shoes');expect(use).not.toHaveBeenCalled();
 fireEvent.change(text(),{target:{value:'edited shoes'}});fireEvent.click(screen.getByRole('button',{name:'Use text'}));expect(use).toHaveBeenCalledWith('edited shoes');
 expect(screen.queryByRole('dialog')).toBeNull();
});
test('unsupported browser provides text fallback without creating recognition',()=>{
 delete window.SpeechRecognition;const use=jest.fn();renderControl(use);open();
 expect(screen.getByRole('status')).toHaveTextContent('unavailable');expect(screen.queryByRole('button',{name:'Start listening'})).toBeNull();
 fireEvent.change(text(),{target:{value:'manual'}});fireEvent.click(screen.getByRole('button',{name:'Use text'}));expect(use).toHaveBeenCalledWith('manual');
});
test('denied permission leaves text fallback',()=>{
 renderControl();open();start();const r=instances[0];act(()=>r.onerror({error:'not-allowed'}));
 expect(screen.getByRole('alert')).toHaveTextContent('permission denied');expect(text()).toBeEnabled();expect(r.abort).toHaveBeenCalled();
});
test('cancel fences stale callbacks and a new recording',()=>{
 const use=jest.fn();renderControl(use);open();start();const r=instances[0],late=r.onresult;
 fireEvent.keyDown(document,{key:'Escape'});expect(r.abort).toHaveBeenCalled();
 open();start();act(()=>late({results:[Object.assign([{transcript:'stale'}],{isFinal:true})]}));
 expect(text()).toHaveValue('');result(instances[1],'new');expect(text()).toHaveValue('new');expect(use).not.toHaveBeenCalled();
});
test('unmount aborts and late callbacks cannot use text',()=>{
 const use=jest.fn();const view=renderControl(use);open();start();const r=instances[0],late=r.onresult;view.unmount();expect(r.abort).toHaveBeenCalled();act(()=>late({results:[]}));expect(use).not.toHaveBeenCalled();
});
test('bounded listening times out and long transcript is bounded on retry',()=>{
 jest.useFakeTimers();renderControl();open();start();act(()=>jest.advanceTimersByTime(20000));expect(screen.getByRole('alert')).toHaveTextContent('timed out');
 expect(instances[0].abort).toHaveBeenCalled();start();result(instances[1],'x'.repeat(200));expect(text()).toHaveValue('x'.repeat(120));
});
test('prefixed recognition and Arabic locale',()=>{
 delete window.SpeechRecognition;window.webkitSpeechRecognition=Recognition;localStorage.setItem('jomla_lang','ar');renderControl();
 fireEvent.click(document.querySelector('.atlas-voice-search'));fireEvent.click(screen.getByRole('dialog').querySelector('.atlas-voice-dialog button'));expect(instances[0].lang).toBe('ar-MA');
});
test('pagehide aborts recording and closes dialog',()=>{
 renderControl();open();start();act(()=>window.dispatchEvent(new Event('pagehide')));expect(instances[0].abort).toHaveBeenCalled();expect(screen.queryByRole('dialog')).toBeNull();
});

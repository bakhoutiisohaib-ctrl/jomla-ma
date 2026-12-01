import {reviewedGoogleWidth} from './ExternalAuthPanel';

test.each([[0,240],[200,200],[234,200],[239,200],[240,240],[274,240],[303,240],[304,304],[319,304],[320,320],[358,320],[1000,320]])('reviewed width at %i is %i',(available,expected)=>{
 expect(reviewedGoogleWidth(available)).toBe(expected);
});
test.each([1,199])('too narrow (%i) fails closed',available=>{
 expect(()=>reviewedGoogleWidth(available)).toThrow('GOOGLE_BUTTON_TOO_NARROW');
});

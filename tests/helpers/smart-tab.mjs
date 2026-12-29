// The editor inserts a tab in inline text by default. Smart Tab
// navigation tests explicitly opt in without resetting later UI choices.
export function smartTab(){
  for(const key of ['rillmark.tab.formats','rillmark.tab.closers']){
    if(localStorage.getItem(key)===null)localStorage.setItem(key,'1');
  }
}

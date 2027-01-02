import unittest,sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from sync import selected_heading_delete,check_markup

class HeadingDeletion(unittest.TestCase):
 def allows(self,en,partial=False,action='delete',alts=None):
  c=dict(id=1,english=en)
  p=dict(id=1,start=int(partial),end=len(en),text=en[int(partial):])
  scope=dict(type='text',selection=dict(lang='en',parts=[p]))
  row=dict(original=en,english='',chinese='',action=action,alternatives=alts or [])
  return selected_heading_delete(scope,c,[row])

 def test_scope(self):
  en=r'\subsection{Title}'
  self.assertTrue(self.allows(en))
  self.assertFalse(self.allows(en,True))
  self.assertFalse(self.allows(en,action='edit'))
  self.assertFalse(self.allows(en,alts=[dict(english='new',chinese='new')]))
  self.assertFalse(selected_heading_delete(None,{},[]))

 def test_protected(self):
  for en in [r'\section{Title}',r'\subsection{A}\label{x}',r'\subsection{\cite{x}}',
             r'\subsection{$x$}',r'\subsection{\(x\)}',r'\subsection{\emph{A}}',
             r'\ref{x}',r'\cite{x}',r'$x$',r'\input{x}']:
   with self.subTest(en=en):
    self.assertFalse(self.allows(en))
    with self.assertRaises(ValueError):check_markup(en,'')

if __name__=='__main__':unittest.main()

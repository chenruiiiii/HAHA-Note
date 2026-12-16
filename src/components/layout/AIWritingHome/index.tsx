'use client';
import './style.scss';
import MainContent from '../MainContent';
import Header from './components/OuterHeader';
import ChatBottom from './components/ChatBottom';

function AIWriting() {
  return (
    <MainContent style={{ justifyContent: 'space-between' }}>
      <Header></Header>
      {/* <CaseContainer></CaseContainer> */}
      <ChatBottom></ChatBottom>
    </MainContent>
  );
}

export default AIWriting;

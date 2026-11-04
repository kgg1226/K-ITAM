export default async function Home(props: PageProps<'/[locale]'>) {
  await props.params
  return (
    <>
      <h1>자산 원장</h1>
      <p>골격이 올라갔습니다. 다음은 페이즈 0 모듈입니다.</p>
    </>
  )
}

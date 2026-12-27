import json

class AliyunSms:
    offline = False

    def __init__(self, client, sign, template):
        self.client, self.sign, self.template = client, sign, template

    @staticmethod
    def options():
        from darabonba.runtime import RuntimeOptions
        return RuntimeOptions(autoretry=False, max_attempts=1, connect_timeout=8000, read_timeout=12000)

    def send(self, phone, challenge):
        from alibabacloud_dypnsapi20170525.models import SendSmsVerifyCodeRequest
        req = SendSmsVerifyCodeRequest(phone_number=phone, country_code='86', sign_name=self.sign,
            template_code=self.template, out_id=challenge, valid_time=300, interval=60, code_type=1,
            code_length=6, auto_retry=0, return_verify_code=False, duplicate_policy=1,
            template_param=json.dumps({'code': '##code##', 'min': '5'}))
        body = self.client.send_sms_verify_code_with_options(req, self.options()).body
        if body.code != 'OK' or body.success is False:
            raise RuntimeError('SMS provider rejected send')

    def verify(self, phone, challenge, code):
        from alibabacloud_dypnsapi20170525.models import CheckSmsVerifyCodeRequest
        req = CheckSmsVerifyCodeRequest(phone_number=phone, country_code='86', out_id=challenge, verify_code=code)
        body = self.client.check_sms_verify_code_with_options(req, self.options()).body
        return body.code == 'OK' and body.success is not False and getattr(body.model, 'verify_result', None) == 'PASS'
